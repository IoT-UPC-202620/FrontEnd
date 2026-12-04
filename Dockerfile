FROM node:20-alpine AS build

WORKDIR /app

# El repo usa pnpm (pnpm-lock.yaml); npm ci falla sin package-lock.json
COPY package.json pnpm-lock.yaml ./
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && corepack prepare pnpm@9 --activate && pnpm install --frozen-lockfile

COPY . .
RUN npx ng build --configuration production && \
    mkdir -p /app/nginx-html && \
    if [ -f dist/Edifika/browser/index.html ]; then \
      cp -r dist/Edifika/browser/. /app/nginx-html/; \
    elif [ -f dist/Edifika/index.html ]; then \
      cp -r dist/Edifika/. /app/nginx-html/; \
    else \
      echo "Angular build output with index.html was not found" && \
      find dist -maxdepth 3 -type f -name index.html && \
      exit 1; \
    fi

FROM nginx:1.27-alpine

# URL del ApiGateway al que nginx reenvia /api/ (se sobreescribe con la variable de entorno del despliegue)
ENV API_GATEWAY_URL=http://localhost:8080
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=build /app/nginx-html/ /usr/share/nginx/html/

EXPOSE 10000

CMD ["nginx", "-g", "daemon off;"]
