# UNO 💜 Maju & Caim — Multiplayer Online

Jogo de UNO em tempo real para 2 jogadores, com as fotos do casal no verso das cartas.

## Estrutura
```
uno-online/
├── server.js          ← servidor Node.js + Socket.io
├── package.json
├── public/
│   └── index.html     ← frontend completo (fotos embutidas)
└── README.md
```

## Deploy no VPS (Ubuntu/Debian)

### 1. Instalar Node.js (se ainda não tiver)
```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
```

### 2. Subir os arquivos no servidor
```bash
# No seu computador, envie a pasta para o VPS:
scp -r uno-online/ usuario@IP_DO_SEU_VPS:~/
```

### 3. Instalar dependências e rodar
```bash
ssh usuario@IP_DO_SEU_VPS
cd uno-online
npm install
node server.js
# Servidor rodando em http://localhost:3000
```

### 4. Manter rodando com PM2 (recomendado)
```bash
npm install -g pm2
pm2 start server.js --name uno-casal
pm2 save
pm2 startup   # para reiniciar automaticamente com o servidor
```

### 5. Abrir a porta no firewall
```bash
sudo ufw allow 3000
```

### 6. (Opcional) Usar domínio + HTTPS com Nginx
```nginx
server {
    listen 80;
    server_name seudominio.com;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
    }
}
```
```bash
sudo apt install nginx
sudo nano /etc/nginx/sites-available/uno
# cole o bloco acima
sudo ln -s /etc/nginx/sites-available/uno /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

# HTTPS com Certbot:
sudo apt install certbot python3-certbot-nginx
sudo certbot --nginx -d seudominio.com
```

## Como jogar
1. Maju acessa `http://IP_DO_VPS:3000` (ou o domínio), digita o nome e entra
2. A sala é criada automaticamente com um código de 6 letras
3. Caim acessa o mesmo link, digita o nome → entra na mesma sala
4. O jogo começa automaticamente quando os dois estão conectados!

## Regras implementadas
- Cartas numéricas 0–9 em 4 cores
- Pular, Inverter, +2, Curinga, Curinga +4
- Penalidade por esquecer o UNO
- Placar acumulado entre rodadas
- Botão de revanche (ambos precisam clicar)
