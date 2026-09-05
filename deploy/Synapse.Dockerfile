FROM ghcr.io/element-hq/synapse:v1.160.0
COPY synapse/relay_policy.py /usr/local/lib/relay_policy.py
ENV PYTHONPATH=/usr/local/lib
USER 991:991
