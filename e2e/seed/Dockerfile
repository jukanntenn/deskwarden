FROM node:22-alpine

WORKDIR /seed
COPY seed.mjs ./

# Exits when everything is seeded; nothing long-running.
CMD ["node", "seed.mjs"]
