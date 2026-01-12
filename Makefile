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
	npm start & npm run tauri:dev

build:
	npm i --legacy-peer-deps

build-desktop:
	@rm -rf src-tauri/target/release/bundle
	npm run tauri:build

test:
	npm run test

lint:
	npm run lint ./src

autoformat:
	npm run pretty
