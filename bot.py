import os
import requests
import pandas as pd
import sys
from datetime import datetime

# Configurações iniciais
TELEGRAM_TOKEN = os.environ.get('TELEGRAM_TOKEN')
TELEGRAM_CHAT_ID = os.environ.get('TELEGRAM_CHAT_ID')

# Usando o endpoint de dados públicos da Binance (evita bloqueio de IP nos EUA)
BINANCE_URL = "https://data-api.binance.vision/api/v3/klines"
SYMBOL = "BTCBRL"
INTERVAL = "4h"
LIMIT = 200

def send_telegram_message(message):
    url = f"https://api.telegram.org/bot{TELEGRAM_TOKEN}/sendMessage"
    payload = {
        "chat_id": TELEGRAM_CHAT_ID,
        "text": message,
        "parse_mode": "Markdown"
    }
    requests.post(url, json=payload)

def get_binance_data():
    params = {"symbol": SYMBOL, "interval": INTERVAL, "limit": LIMIT}
    response = requests.get(BINANCE_URL, params=params)
    
    # Trava de segurança: verifica se a resposta foi bem-sucedida (código 200)
    if response.status_code != 200:
        print(f"Erro na API da Binance. Status: {response.status_code}")
        print(f"Resposta: {response.text}")
        sys.exit(1)
        
    data = response.json()
    
    # Trava de segurança: verifica se os dados são uma lista
    if not isinstance(data, list) or len(data) == 0:
        print("Erro: A API retornou dados vazios ou em formato inesperado.")
        print(f"Resposta: {data}")
        sys.exit(1)

    df = pd.DataFrame(data, columns=['timestamp', 'open', 'high', 'low', 'close', 'volume', 'close_time', 'qav', 'num_trades', 'taker_base_vol', 'taker_quote_vol', 'ignore'])
    df['close'] = df['close'].astype(float)
    df['volume'] = df['volume'].astype(float)
    return df

def calculate_indicators(df):
    # RSI 14
    delta = df['close'].diff()
    gain = (delta.where(delta > 0, 0)).rolling(window=14).mean()
    loss = (-delta.where(delta < 0, 0)).rolling(window=14).mean()
    rs = gain / loss
    df['RSI'] = 100 - (100 / (1 + rs))
    
    # EMA 50 e 200
    df['EMA50'] = df['close'].ewm(span=50, adjust=False).mean()
    df['EMA200'] = df['close'].ewm(span=200, adjust=False).mean()
    
    return df

def check_signals(df):
    last = df.iloc[-1]
    prev = df.iloc[-2]
    price = last['close']
    
    print(f"Preço atual: R$ {price:,.2f} | RSI: {last['RSI']:.1f} | EMA200: R$ {last['EMA200']:,.2f}")
    
    # Lógica de Sinal
    if price > last['EMA200'] and last['RSI'] < 40 and prev['RSI'] >= 40:
        msg = f"🟢 *SINAL DE COMPRA* — BTC/BRL\n"
        msg += f"Preço: R$ {price:,.2f}\n"
        msg += f"RSI: {last['RSI']:.1f}\n"
        msg += f"Tendência (EMA200): Alta\n"
        msg += f"Sugestão: Comprar 20% do saldo em BRL.\n"
        msg += f"⚠️ *Paper Trading ativado* (Simulação registrada)\n\n"
        msg += f"_Não é recomendação financeira._"
        send_telegram_message(msg)
        print("Sinal de COMPRA enviado!")
        
    elif price > last['EMA200'] and last['RSI'] > 70 and prev['RSI'] <= 70:
        msg = f"🔴 *SINAL DE VENDA PARCIAL* — BTC/BRL\n"
        msg += f"Preço: R$ {price:,.2f}\n"
        msg += f"RSI: {last['RSI']:.1f}\n"
        msg += f"Tendência (EMA200): Alta\n"
        msg += f"Sugestão: Vender 20% do seu BTC.\n"
        msg += f"⚠️ *Paper Trading ativado* (Simulação registrada)\n\n"
        msg += f"_Não é recomendação financeira._"
        send_telegram_message(msg)
        print("Sinal de VENDA enviado!")
    else:
        print("Nenhum sinal no momento. Aguardando próximo candle.")

if __name__ == "__main__":
    print("Buscando dados da Binance...")
    df = get_binance_data()
    df = calculate_indicators(df)
    print("Verificando sinais...")
    check_signals(df)
    print("Execução finalizada.")
