FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium xvfb x11vnc novnc websockify nginx apache2-utils ca-certificates fonts-liberation util-linux && rm -rf /var/lib/apt/lists/*
RUN useradd -m -s /usr/sbin/nologin browser
COPY start.sh /usr/local/bin/start-x-browser
RUN chmod 0755 /usr/local/bin/start-x-browser
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/start-x-browser"]
