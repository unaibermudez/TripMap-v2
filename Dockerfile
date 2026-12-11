# Imagen de producción: la API de Spring con la SPA dentro del jar.
# El contexto es la raíz del repo porque hace falta web/ y api/ (por eso el
# Dockerfile está aquí y no en api/). Los tests corren en la CI, no aquí.
# Es multiarquitectura: en la CI se construye en un runner arm64 para la instancia.

FROM node:22-slim AS web
WORKDIR /repo/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
# El typecheck de web/ importa el seed de Islandia desde api/.
COPY api/src/main/resources/seed ../api/src/main/resources/seed
RUN npm run build

FROM eclipse-temurin:25-jdk AS api
WORKDIR /api
COPY api/mvnw ./
COPY api/.mvn .mvn
COPY api/pom.xml ./
COPY api/src src
# Spring sirve classpath:/static/: la SPA entra en el jar al empaquetarlo.
COPY --from=web /repo/web/dist src/main/resources/static
RUN --mount=type=cache,target=/root/.m2 ./mvnw -B -q package -DskipTests \
    && cp target/tripmap-api-*.jar /app.jar

FROM eclipse-temurin:25-jre
# curl: lo usa el healthcheck del compose.
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --no-create-home tripmap
COPY --from=api /app.jar /app/app.jar
USER tripmap
EXPOSE 8080
# Con el límite de memoria del contenedor, la JVM dimensiona el heap sola.
ENV JAVA_OPTS="-XX:MaxRAMPercentage=65 -XX:+ExitOnOutOfMemoryError"
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/app.jar"]