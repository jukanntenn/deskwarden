FROM alpine:3.21

# chrony as a pure NTP client with CAP_SYS_TIME (granted in compose.yaml):
# it steps the Docker VM kernel clock, which every container shares.
RUN apk add --no-cache chrony
COPY chrony.conf /etc/chrony/chrony.conf

CMD ["sh", "-c", "mkdir -p /var/run/chrony && exec chronyd -d"]
