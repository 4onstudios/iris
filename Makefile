run:
	@lsof -ti:3000 -ti:8080 | xargs kill -9 2>/dev/null || true
	@sleep 1
	npm start & npm run local

dev:
	@lsof -ti:3000 -ti:8080 | xargs kill -9 2>/dev/null || true
	@sleep 1
	npm start & npm run local

desktop:
	@set -e; \
	node_version="$$(tr -d '[:space:]' < .nvmrc)"; \
	NVM_DIR="$${NVM_DIR:-$$HOME/.nvm}"; \
	if [ -s "$$NVM_DIR/nvm.sh" ]; then \
		. "$$NVM_DIR/nvm.sh"; \
		nvm install "$$node_version"; \
		nvm use "$$node_version"; \
	elif command -v asdf >/dev/null 2>&1; then \
		if ! ASDF_NODEJS_VERSION="$$node_version" asdf exec node --version >/dev/null 2>&1; then \
			asdf install nodejs "$$node_version"; \
		fi; \
		node_dir="$$(asdf where nodejs "$$node_version")/bin"; \
		export PATH="$$node_dir:$$PATH"; \
	else \
		echo "Install nvm or asdf to select the Node.js version pinned in .nvmrc." >&2; \
		echo "With asdf: asdf install nodejs $$node_version" >&2; \
		echo "With nvm: nvm install $$node_version" >&2; \
		exit 1; \
	fi; \
	echo "Using Node.js $$(node --version) at $$(command -v node)"; \
	lsof -ti:3000 -ti:8080 | xargs kill -9 2>/dev/null || true; \
	sleep 1; \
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
