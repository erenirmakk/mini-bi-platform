# --- 1. Aşama: Geliştirme Ortamı ---
FROM node:20-alpine AS development

WORKDIR /app

COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

COPY . .

EXPOSE 5173

CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--port", "5173"]


# --- 2. Aşama: Üretim Derlemesi (Builder) ---
FROM development AS builder

RUN npm run build


# --- 3. Aşama: Üretim Sunucusu (Nginx) ---
FROM nginx:1.27-alpine AS production

RUN rm -f /etc/nginx/conf.d/default.conf

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]