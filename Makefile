.PHONY: image browser-image chromium-family-image icons verify check test typecheck build package smoke smoke-chrome smoke-firefox smoke-chromium-family smoke-chromium smoke-brave smoke-edge smoke-opera workflow-lint shell clean

IMAGE ?= chgk-preliminary-rating-test
BROWSER_IMAGE ?= chgk-preliminary-rating-browser-test
CHROMIUM_FAMILY_IMAGE ?= chgk-preliminary-rating-chromium-family-test
BROWSER_CACHE_VOLUME ?= chgk-preliminary-rating-webdriver-cache
ACTIONLINT_IMAGE := rhysd/actionlint:1.7.12@sha256:b1934ee5f1c509618f2508e6eb47ee0d3520686341fec936f3b79331f9315667
OUTPUT_DIR := $(CURDIR)/.output
ICON_DIR := $(CURDIR)/public/icon
RUN := docker run --rm --init --volume "$(OUTPUT_DIR):/app/.output" $(IMAGE)
ICON_RUN := docker run --rm --init --volume "$(ICON_DIR):/app/public/icon" $(IMAGE)
BROWSER_RUN := docker run --rm --init --security-opt seccomp=unconfined --volume "$(CURDIR)/test-results:/app/test-results" --volume "$(BROWSER_CACHE_VOLUME):/webdriver-cache" $(BROWSER_IMAGE)
CHROMIUM_FAMILY_RUN := docker run --rm --init --platform linux/amd64 --security-opt seccomp=unconfined --volume "$(CURDIR)/test-results:/app/test-results" --volume "$(BROWSER_CACHE_VOLUME):/webdriver-cache" $(CHROMIUM_FAMILY_IMAGE)

image:
	@mkdir -p "$(OUTPUT_DIR)"
	docker build --target test --tag $(IMAGE) .

browser-image:
	@mkdir -p "$(CURDIR)/test-results"
	docker build --target browser-test --tag $(BROWSER_IMAGE) .

chromium-family-image:
	@mkdir -p "$(CURDIR)/test-results"
	docker build --platform linux/amd64 --target chromium-family-test --tag $(CHROMIUM_FAMILY_IMAGE) .

icons: image
	@mkdir -p "$(ICON_DIR)"
	$(ICON_RUN) pnpm icons

verify:
	docker build --target verify --tag $(IMAGE)-verified .

check: image
	$(RUN) pnpm check

test: image
	$(RUN) pnpm test

typecheck: image
	$(RUN) pnpm typecheck

build: image
	$(RUN) pnpm build:all

package: image
	$(RUN) pnpm package

smoke: smoke-chrome smoke-firefox

smoke-chrome: browser-image
	$(BROWSER_RUN) pnpm smoke:chrome

smoke-firefox: browser-image
	$(BROWSER_RUN) pnpm smoke:firefox

smoke-chromium-family: smoke-chromium smoke-brave smoke-edge smoke-opera

smoke-chromium: chromium-family-image
	$(CHROMIUM_FAMILY_RUN) pnpm smoke:chromium

smoke-brave: chromium-family-image
	$(CHROMIUM_FAMILY_RUN) pnpm smoke:brave

smoke-edge: chromium-family-image
	$(CHROMIUM_FAMILY_RUN) pnpm smoke:edge

smoke-opera: chromium-family-image
	$(CHROMIUM_FAMILY_RUN) pnpm smoke:opera

workflow-lint:
	docker run --rm --volume "$(CURDIR):/repo" --workdir /repo $(ACTIONLINT_IMAGE) -color

shell: image
	$(RUN) sh

clean:
	-docker image rm $(IMAGE) $(IMAGE)-verified $(BROWSER_IMAGE) $(CHROMIUM_FAMILY_IMAGE)
	-docker volume rm $(BROWSER_CACHE_VOLUME)
