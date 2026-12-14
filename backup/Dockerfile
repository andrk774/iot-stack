# Оба образа закреплены. Не скачиваем меняющиеся пакеты при каждой сборке.
FROM amazon/aws-cli:2.27.49@sha256:1b7003e3ecb737b7533d8e16a547b4bc36e912508c3532ae51003aad8d0cd41d AS aws
FROM postgres:16@sha256:ce81150802644ddfac1db4da9e63be6f2a3818aa6ee98a7a28838aeea65dc37a
COPY --from=aws /usr/local/aws-cli/ /usr/local/aws-cli/
ENV PATH="/usr/local/aws-cli/v2/current/bin:${PATH}"
COPY --chmod=755 backup.sh restore.sh /usr/local/bin/
RUN aws --version && pg_dump --version && pg_restore --version
VOLUME /backups
ENTRYPOINT []
CMD ["backup.sh", "schedule"]
