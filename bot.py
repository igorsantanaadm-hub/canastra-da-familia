import os
import requests
import pandas as pd
import json
import sys
from datetime import datetime, timezone

TELEGRAM_TOKEN = os.environ.get('TELEGRAM_TOKEN')
TELEGRAM_CHAT_ID = os.environ.get('TELEGRAM_CHAT_ID')
BINANCE_URL = "https://data-api.binance.vision/api/v3/klines"
SYMBOL = "BTCBRL"
INTERVAL = "4h"
LIMIT = 200
STATE_FILE = "state.json"

def load_state():
    state = {
        "balance_brl": 100.0,   
        "balance_btc": 0.00024, 
        "alerts_today": 0,
        "last_alert_date": "",
        "last_signal_type": "", 
        "trades": []
    }
    if os.path.exists(STATE_FILE):
        try:
            with open(STATE_FILE, 'r') as f:
                saved_state = json.load(f)
                # Atualiza o state com o que foi salvo, mantendo os padrões se faltar algo
                state.update(saved_state)
        except Exception as e:
            print(f"Erro ao ler state.json: {e}. Usando estado padrão.")
    return state

def save_state(state):
    with open(STATE_FILE, 'w') as f:
        json.dump(state, f, indent=4)

def send_telegram_message(message):
    url = f"https://api.telegram.org/bot{TELEGRAM_TOKEN}/sendMessage"
    requests.post(url, json={"chat_id": TELEGRAM_CHAT_ID, "text": message, "parse_mode": "Markdown"})

def get_binance_data():
    params = {"symbol": SYMBOL, "interval": INTERVAL, "limit": LIMIT}
    response = requests.get(BINANCE_URL, params=params)
    if response.status_code != 200:
        print(f"Erro API: {response.status_code}")
        sys.exit(1)
    
    df = pd.DataFrame(response.json(), columns=['timestamp', 'open', 'high', 'low', 'close', 'volume', 'close_time', 'qav', 'num_trades', 'taker_base_vol', 'taker_quote_vol', 'ignore'])
    df['open'] = df['open'].astype(float)
    df['high'] = df['high'].astype(float)
    df['low'] = df['low'].astype(float)
    df['close'] = df['close'].astype(float)
    df['volume'] = df['volume'].astype(float)
    return df

def calculate_indicators(df):
    # RSI
    delta = df['close'].diff()
    gain = (delta.where(delta > 0, 0)).rolling(window=14).mean()
    loss = (-delta.where(delta < 0, 0)).rolling(window=14).mean()
    rs = gain / loss
    df['RSI'] = 100 - (100 / (1 + rs))
    
    # EMA200
    df['EMA200'] = df['close'].ewm(span=200, adjust=False).mean()
    
    # Filtro de Volume (Média de 20 períodos)
    df['VOL_MA20'] = df['volume'].rolling(window=20).mean()
    
    # ATR (Average True Range) de 14 períodos
    df['TR'] = pd.concat([
        df['high'] - df['low'],
        (df['high'] - df['close'].shift()).abs(),
        (df['low'] - df['close'].shift()).abs()
    ], axis=1).max(axis=1)
    df['ATR'] = df['TR'].rolling(window=14).mean()
    
    return df

def check_signals(df, state):
    last = df.iloc[-1]
    prev = df.iloc[-2]
    price = last['close']
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    
    if state['last_alert_date'] != today:
        state['alerts_today'] = 0
        state['last_alert_date'] = today
        
    print(f"Preço: R$ {price:,.2f} | RSI: {last['RSI']:.1f} | Vol: {last['volume']:.0f} | VolMA: {last['VOL_MA20']:.0f} | ATR: {last['ATR']:.2f}")

    if state['alerts_today'] >= 3:
        print("Limite de alertas diários atingido.")
        return state

    # Reset do estado de sinal se o RSI normalizar
    if 40 <= last['RSI'] <= 60:
        state['last_signal_type'] = ""

    # Filtro de Volume: Volume atual deve ser pelo menos 20% maior que a média de 20 períodos
    volume_confirmado = last['volume'] > (last['VOL_MA20'] * 1.2)

    # --- OPÇÃO C: SINAL DE COMPRA (Promoção / RSI) ---
    if last['RSI'] < 30 and state['last_signal_type'] != "BUY_RSI":
        if not volume_confirmado:
            print("RSI baixo, mas volume fraco. Ignorando falso sinal.")
            return state

        # Cálculo do Stop Loss via ATR (Preço - 2 * ATR)
        stop_loss = price - (2 * last['ATR'])
        
        msg = f"🟢 *SINAL DE COMPRA (Oportunidade)* — BTC/BRL\n"
        msg += f"Preço: R$ {price:,.2f}\n"
        msg += f"RSI: {last['RSI']:.1f} (Sobrevendido)\n"
        msg += f"Volume: Alto (Confirmado 📊)\n"
        msg += f"Tendência: {'Alta' if price > last['EMA200'] else 'Baixa'}\n\n"
        msg += f"💡 *Sugestão:* Comprar com 20% do saldo em BRL.\n"
        msg += f"🛑 *Stop Loss (ATR):* Vender se cair para R$ {stop_loss:,.2f}\n"
        
        buy_amount = 20.0 
        btc_bought = buy_amount / price
        state['balance_brl'] -= buy_amount
        state['balance_btc'] += btc_bought
        state['last_signal_type'] = "BUY_RSI"
        
        msg += f"\n📝 *Paper Trading:* Comprou {btc_bought:.6f} BTC simulados."
        send_telegram_message(msg)
        state['alerts_today'] += 1
        print("Sinal de COMPRA (RSI) enviado!")

    # --- OPÇÃO C: SINAL DE COMPRA (Tendência) ---
    elif price > last['EMA200'] and last['RSI'] < 40 and state['last_signal_type'] != "BUY_TREND":
        if not volume_confirmado:
            print("Pullback na tendência, mas volume fraco. Ignorando.")
            return state

        stop_loss = price - (2 * last['ATR'])
        
        msg = f"🟢 *SINAL DE COMPRA (Tendência)* — BTC/BRL\n"
        msg += f"Preço: R$ {price:,.2f}\n"
        msg += f"RSI: {last['RSI']:.1f} (Pullback)\n"
        msg += f"Volume: Alto (Confirmado 📊)\n"
        msg += f"Tendência: Alta (Acima da EMA200)\n\n"
        msg += f"💡 *Sugestão:* Comprar com 20% do saldo em BRL.\n"
        msg += f"🛑 *Stop Loss (ATR):* Vender se cair para R$ {stop_loss:,.2f}\n"
        
        buy_amount = 20.0
        btc_bought = buy_amount / price
        state['balance_brl'] -= buy_amount
        state['balance_btc'] += btc_bought
        state['last_signal_type'] = "BUY_TREND"
        
        msg += f"\n📝 *Paper Trading:* Comprou {btc_bought:.6f} BTC simulados."
        send_telegram_message(msg)
        state['alerts_today'] += 1
        print("Sinal de COMPRA (Tendência) enviado!")

    # --- SINAL DE VENDA ---
    elif price > last['EMA200'] and last['RSI'] > 70 and state['last_signal_type'] != "SELL" and state['balance_btc'] > 0:
        stop_loss = price + (2 * last['ATR'])
        
        msg = f"🔴 *SINAL DE VENDA PARCIAL* — BTC/BRL\n"
        msg += f"Preço: R$ {price:,.2f}\n"
        msg += f"RSI: {last['RSI']:.1f} (Sobrecomprado)\n\n"
        msg += f"💡 *Sugestão:* Vender 20% do seu BTC.\n"
        msg += f"🛑 *Stop Loss (ATR):* Recomprar se subir para R$ {stop_loss:,.2f}\n"
        
        btc_to_sell = state['balance_btc'] * 0.20
        brl_received = btc_to_sell * price
        state['balance_btc'] -= btc_to_sell
        state['balance_brl'] += brl_received
        state['last_signal_type'] = "SELL"
        
        msg += f"\n📝 *Paper Trading:* Vendeu {btc_to_sell:.6f} BTC simulados."
        send_telegram_message(msg)
        state['alerts_today'] += 1
        print("Sinal de VENDA enviado!")

    return state

if __name__ == "__main__":
    state = load_state()
    df = get_binance_data()
    df = calculate_indicators(df)
    state = check_signals(df, state)
    save_state(state)
