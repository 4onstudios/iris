run:
	npm run local

desktop:
	npm run tauri:dev

build:
	npm i --legacy-peer-deps

build-desktop:
	npm run tauri:build

test:
	npm run test

lint:
	npm run lint ./src

autoformat:
	npm run pretty
