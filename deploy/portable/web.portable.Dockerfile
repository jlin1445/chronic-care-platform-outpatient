FROM node:22-bookworm-slim AS patient-build
WORKDIR /build
COPY apps/patient-app/package.json apps/patient-app/package-lock.json ./
RUN npm ci
COPY apps/patient-app ./
RUN npm run build

FROM node:22-bookworm-slim AS clinician-build
WORKDIR /build
COPY apps/clinician-app/package.json apps/clinician-app/package-lock.json ./
RUN npm ci
COPY apps/clinician-app ./
RUN npm run build && npm run build:mobile

FROM nginx:1.27-alpine
COPY deploy/portable/nginx.portable.conf /etc/nginx/conf.d/default.conf
COPY --from=patient-build /build/dist /usr/share/nginx/html/patient
COPY --from=clinician-build /build/dist /usr/share/nginx/html/clinician
COPY --from=clinician-build /build/dist-mobile /usr/share/nginx/html/clinician/m
COPY apps/admin-app /usr/share/nginx/html/admin
COPY apps/partner-app /usr/share/nginx/html/partner
EXPOSE 8080 8081 8082 8083
