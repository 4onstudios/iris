run:
	@lsof -ti:3000 -ti:8080 | xargs kill -9 2>/dev/null || true
	@sleep 1
	npm start & npm run local

dev:
	@lsof -ti:3000 -ti:8080 | xargs kill -9 2>/dev/null || true
	@sleep 1
	npm start & npm run local

desktop:
	@lsof -ti:3000 -ti:8080 | xargs kill -9 2>/dev/null || true
	@sleep 1
	npm run tauri:dev:setup

agent-service:
	@lsof -ti:8080 | xargs kill -9 2>/dev/null || true
	@sleep 1
	npm run agent:service

desktop-service:
	npm run desktop:service

build:
	npm i --legacy-peer-deps

build-desktop:
	@rm -rf src-tauri/target/release/bundle
	npm run desktop:setup
	npm run tauri:build
	npm run desktop:prepare-distribution
	npm run desktop:package-dmg

test:
	PATH="/opt/homebrew/bin:$$PATH" npm run test

lint:
	npm run lint ./src

autoformat:
	npm run pretty
