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
    if os.path.exists(STATE_FILE):
        with open(STATE_FILE, 'r') as f:
            return json.load(f)
    return {
        "balance_brl": 100.0,   # Simulando que você separou R$ 100 para BRL
        "balance_btc": 0.00024, # Simulando que você tem R$ 100 em BTC
        "alerts_today": 0,
        "last_alert_date": "",
        "last_signal_type": "", # Evita alertas repetidos
        "trades": []
    }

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
    return df

def check_signals(df, state):
    last = df.iloc[-1]
    prev = df.iloc[-2]
    price = last['close']
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    
    if state['last_alert_date'] != today:
        state['alerts_today'] = 0
        state['last_alert_date'] = today
        
    print(f"Preço: R$ {price:,.2f} | RSI: {last['RSI']:.1f} | EMA200: R$ {last['EMA200']:,.2f}")

    if state['alerts_today'] >= 3:
        print("Limite de alertas diários atingido.")
        return state

    # RESET do estado de sinal se o RSI normalizar (evita spam)
    if 40 <= last['RSI'] <= 60:
        state['last_signal_type'] = ""

    # --- OPÇÃO C: SINAL DE COMPRA (Promoção) ---
    # RSI abaixo de 30, independente da EMA200
    if last['RSI'] < 30 and state['last_signal_type'] != "BUY_RSI":
        msg = f"🟢 *SINAL DE COMPRA (Oportunidade)* — BTC/BRL\n"
        msg += f"Preço: R$ {price:,.2f}\nRSI: {last['RSI']:.1f} (Sobrevendido)\n"
        msg += f"Tendência: {'Alta' if price > last['EMA200'] else 'Baixa'}\n"
        msg += f"💡 *Sugestão:* Comprar com 20% do seu saldo em BRL.\n"
        
        buy_amount = 20.0 # Simulando R$ 20
        btc_bought = buy_amount / price
        state['balance_brl'] -= buy_amount
        state['balance_btc'] += btc_bought
        state['last_signal_type'] = "BUY_RSI"
        
        msg += f"📝 *Paper Trading:* Comprou {btc_bought:.6f} BTC simulados."
        send_telegram_message(msg)
        state['alerts_today'] += 1
        print("Sinal de COMPRA (RSI) enviado!")

    # --- OPÇÃO C: SINAL DE COMPRA (Tendência) ---
    # Preço acima da EMA200 e RSI em pullback (abaixo de 40)
    elif price > last['EMA200'] and last['RSI'] < 40 and state['last_signal_type'] != "BUY_TREND":
        msg = f"🟢 *SINAL DE COMPRA (Tendência)* — BTC/BRL\n"
        msg += f"Preço: R$ {price:,.2f}\nRSI: {last['RSI']:.1f} (Pullback)\n"
        msg += f"Tendência: Alta (Acima da EMA200)\n"
        msg += f"💡 *Sugestão:* Comprar com 20% do seu saldo em BRL.\n"
        
        buy_amount = 20.0
        btc_bought = buy_amount / price
        state['balance_brl'] -= buy_amount
        state['balance_btc'] += btc_bought
        state['last_signal_type'] = "BUY_TREND"
        
        msg += f"📝 *Paper Trading:* Comprou {btc_bought:.6f} BTC simulados."
        send_telegram_message(msg)
        state['alerts_today'] += 1
        print("Sinal de COMPRA (Tendência) enviado!")

    # --- SINAL DE VENDA ---
    elif price > last['EMA200'] and last['RSI'] > 70 and state['last_signal_type'] != "SELL" and state['balance_btc'] > 0:
        msg = f"🔴 *SINAL DE VENDA PARCIAL* — BTC/BRL\n"
        msg += f"Preço: R$ {price:,.2f}\nRSI: {last['RSI']:.1f} (Sobrecomprado)\n"
        msg += f"💡 *Sugestão:* Vender 20% do seu BTC.\n"
        
        btc_to_sell = state['balance_btc'] * 0.20
        brl_received = btc_to_sell * price
        state['balance_btc'] -= btc_to_sell
        state['balance_brl'] += brl_received
        state['last_signal_type'] = "SELL"
        
        msg += f"📝 *Paper Trading:* Vendeu {btc_to_sell:.6f} BTC simulados."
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
