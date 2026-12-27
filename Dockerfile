# The portal: the built pages, the built mails and the program of the console. The yggdrasil source is a second build context:
#   docker build --build-context yggdrasil=../yggdrasil .
# The pages and the program are built on the machine's own processor for the processor of the image.
# No shell and no system in the result. Run it with a read-only root file system: it writes nothing.
FROM --platform=$BUILDPLATFORM docker.io/library/node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS pages
WORKDIR /src/yggdrasil/packages/ui
COPY --from=yggdrasil packages/ui .
WORKDIR /src/draupnir
COPY . .
RUN npm ci && npm run build

FROM --platform=$BUILDPLATFORM docker.io/library/golang:1.27.5-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS program
WORKDIR /src
COPY --from=yggdrasil serve/ .
ARG TARGETOS
ARG TARGETARCH
RUN CGO_ENABLED=0 GOOS=${TARGETOS} GOARCH=${TARGETARCH} go build -trimpath -ldflags="-s -w" -o /serve .

FROM scratch
LABEL org.opencontainers.image.licenses="Apache-2.0"
COPY --from=program /serve /serve
COPY --from=pages /src/draupnir/app/dist /files
COPY --from=pages /src/draupnir/dist-mail /mail
USER 65532:65532
EXPOSE 8080 8081
# The deployment adds -odin=<internal address of Odin>.
ENTRYPOINT ["/serve", "-files=/files", "-base=/", "-mail=/mail", "-frame-preview=/_preview/"]
