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

# --- Gerenciamento de Estado (Memória do Bot) ---
def load_state():
    if os.path.exists(STATE_FILE):
        with open(STATE_FILE, 'r') as f:
            return json.load(f)
    return {
        "balance_brl": 0.0,
        "balance_btc": 0.00048, # Você tem ~R$200 em BTC
        "alerts_today": 0,
        "last_alert_date": "",
        "trades": []
    }

def save_state(state):
    with open(STATE_FILE, 'w') as f:
        json.dump(state, f, indent=4)

def send_telegram_message(message):
    url = f"https://api.telegram.org/bot{TELEGRAM_TOKEN}/sendMessage"
    requests.post(url, json={"chat_id": TELEGRAM_CHAT_ID, "text": message, "parse_mode": "Markdown"})

# --- Dados e Indicadores ---
def get_binance_data():
    params = {"symbol": SYMBOL, "interval": INTERVAL, "limit": LIMIT}
    response = requests.get(BINANCE_URL, params=params)
    if response.status_code != 200:
        print(f"Erro API: {response.status_code}")
        sys.exit(1)
    
    df = pd.DataFrame(response.json(), columns=['timestamp', 'open', 'high', 'low', 'close', 'volume', 'close_time', 'qav', 'num_trades', 'taker_base_vol', 'taker_quote_vol', 'ignore'])
    df['close'] = df['close'].astype(float)
    return df

def calculate_indicators(df):
    delta = df['close'].diff()
    gain = (delta.where(delta > 0, 0)).rolling(window=14).mean()
    loss = (-delta.where(delta < 0, 0)).rolling(window=14).mean()
    rs = gain / loss
    df['RSI'] = 100 - (100 / (1 + rs))
    df['EMA200'] = df['close'].ewm(span=200, adjust=False).mean()
    return df

# --- Lógica Principal ---
def check_signals(df, state):
    last = df.iloc[-1]
    prev = df.iloc[-2]
    price = last['close']
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    
    # Reseta contador de alertas se mudou o dia
    if state['last_alert_date'] != today:
        state['alerts_today'] = 0
        state['last_alert_date'] = today
        
    print(f"Preço: R$ {price:,.2f} | RSI: {last['RSI']:.1f} | Alertas hoje: {state['alerts_today']}/3")

    # Limite de 3 alertas por dia
    if state['alerts_today'] >= 3:
        print("Limite de alertas diários atingido.")
        return state

    # SINAL DE COMPRA
    if price > last['EMA200'] and last['RSI'] < 40 and prev['RSI'] >= 40:
        msg = f"🟢 *SINAL DE COMPRA* — BTC/BRL\nPreço: R$ {price:,.2f}\nRSI: {last['RSI']:.1f}\nSugestão: Comprar com 20% do saldo em BRL."
        
        # Simulação Paper Trading
        buy_amount_brl = 40.0 # Exemplo: R$ 40
        btc_bought = buy_amount_brl / price
        state['balance_brl'] -= buy_amount_brl
        state['balance_btc'] += btc_bought
        state['alerts_today'] += 1
        state['trades'].append({"date": today, "type": "BUY", "price": price, "amount": btc_bought})
        
        msg += f"\n📝 *Paper Trading:* Comprou {btc_bought:.6f} BTC simulados."
        send_telegram_message(msg)
        print("Sinal de COMPRA enviado!")

    # SINAL DE VENDA
    elif price > last['EMA200'] and last['RSI'] > 70 and prev['RSI'] <= 70 and state['balance_btc'] > 0:
        msg = f"🔴 *SINAL DE VENDA PARCIAL* — BTC/BRL\nPreço: R$ {price:,.2f}\nRSI: {last['RSI']:.1f}\nSugestão: Vender 20% do seu BTC."
        
        # Simulação Paper Trading (Vendendo 20% do saldo)
        btc_to_sell = state['balance_btc'] * 0.20
        brl_received = btc_to_sell * price
        state['balance_btc'] -= btc_to_sell
        state['balance_brl'] += brl_received
        state['alerts_today'] += 1
        state['trades'].append({"date": today, "type": "SELL", "price": price, "amount": btc_to_sell})
        
        msg += f"\n📝 *Paper Trading:* Vendeu {btc_to_sell:.6f} BTC simulados por R$ {brl_received:,.2f}."
        send_telegram_message(msg)
        print("Sinal de VENDA enviado!")

    return state

if __name__ == "__main__":
    state = load_state()
    df = get_binance_data()
    df = calculate_indicators(df)
    state = check_signals(df, state)
    save_state(state) # Salva a memória atualizada
