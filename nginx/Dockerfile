# Build context must be the repository root:
#   docker build -f nginx/Dockerfile .
# Pattern adapted from one of our earlier projects.

# Stage 1: build the React app
FROM node:20-alpine AS build
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-fund --no-audit
COPY frontend/ ./
RUN npm run build

# Stage 2: serve the built files with nginx, which also forwards /api/ to the backend
FROM nginx:1.27-alpine
COPY nginx/nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
