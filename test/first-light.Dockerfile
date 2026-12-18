# Diagnostic only. Feed this file on stdin, never send the project as build context.
FROM node@sha256:0042e17d232a87a2cd485be1da7900fca4d10a4ad11b29e9285da1d2e54798c9
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends \
    ca-certificates curl gpgv bubblewrap && rm -rf /var/lib/apt/lists/*
USER node
WORKDIR /home/node
# Pass --build-arg TIRION_INSTALLER_SHA256=<independently reviewed digest>.
# No default: a missing pin or a change on main must stop the build.
ARG TIRION_INSTALLER_SHA256
RUN : "${TIRION_INSTALLER_SHA256:?installer SHA-256 required}" && \
    test "${#TIRION_INSTALLER_SHA256}" -eq 64 && \
    case "$TIRION_INSTALLER_SHA256" in *[!0-9a-fA-F]*) exit 1 ;; esac && \
    curl --fail --silent --show-error --location --proto '=https' --max-time 60 \
    https://raw.githubusercontent.com/tirioncode/tirion/main/install.sh -o tirion-install.sh && \
    printf '%s  tirion-install.sh\n' "$TIRION_INSTALLER_SHA256" | sha256sum --check --strict --status && \
    sh ./tirion-install.sh --version 0.4.0.980 --no-app --no-shell-update && \
    rm tirion-install.sh && \
    /home/node/.local/bin/tirion --version
ENV PATH="/home/node/.local/bin:${PATH}"
ENTRYPOINT ["/home/node/.local/bin/tirion"]
CMD ["doctor", "--linux-sandbox", "--no-update-check"]
