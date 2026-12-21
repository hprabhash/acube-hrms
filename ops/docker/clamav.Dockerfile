# syntax=docker/dockerfile:1
# ClamAV (clamd on 3310, with freshclam updating signatures), for the upload scan. Z-55, D-35.
# The official image; pin it to a digest before the first production build (runbook).
FROM clamav/clamav:stable
EXPOSE 3310
