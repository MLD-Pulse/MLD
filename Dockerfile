# Stage 1: build the React site (vite writes to ../dist)
FROM node:22-slim AS web
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: Java backend, which also serves the site from ./web
FROM eclipse-temurin:17-jdk
WORKDIR /app

COPY lib ./lib
COPY src ./src
RUN mkdir -p bin && javac -cp "lib/postgresql-42.7.3.jar:src" -d bin src/main/Main.java src/api/*.java src/report/*.java src/service/*.java src/database/*.java
COPY --from=web /app/dist ./web

ENV PORT=3000
EXPOSE 3000

CMD ["java", "-XX:MaxRAMPercentage=50", "-cp", "lib/postgresql-42.7.3.jar:bin", "main.Main"]
