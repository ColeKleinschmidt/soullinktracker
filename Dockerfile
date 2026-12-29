# The hosted website: the React app is built first, then the Python server runs it.

FROM node:22-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
# The page's reader of the game reads the tables the helper reads, found at ../../../tools/data from web/src/emulator: here that is /tools/data. (The COPY fails if
# there are none, rather than building a player that tracks nothing.)
COPY tools/data/reader_*.json /tools/data/
# The list of games (which can be played, which are planned) is the server's own file, read by the start page and the game picker too: web/src/lib/catalogue.ts finds it at
# ../../../tracker/data from web/src/lib, which here is /tracker/data.
COPY tracker/data/games.json /tracker/data/
RUN npm run build

FROM python:3.15-slim
ENV PYTHONUNBUFFERED=1
WORKDIR /app
COPY tracker/requirements.txt tracker/
RUN pip install --no-cache-dir -r tracker/requirements.txt
COPY tracker/ tracker/
# Players download these from the site.
COPY ["lua/soullink_reader.lua", "lua/READ ME.txt", "lua/"]
COPY --from=web /web/dist web/dist
RUN useradd --create-home app
USER app
# Settings come from the host's environment: MONGODB_URI, DISCORD_CLIENT_ID,
# DISCORD_CLIENT_SECRET and PUBLIC_URL.
CMD ["python", "-m", "tracker", "--hosted"]
