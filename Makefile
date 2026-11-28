.PHONY: image browser-image verify check test typecheck build package smoke smoke-chrome smoke-firefox workflow-lint shell clean

IMAGE ?= chgk-preliminary-rating-test
BROWSER_IMAGE ?= chgk-preliminary-rating-browser-test
BROWSER_CACHE_VOLUME ?= chgk-preliminary-rating-webdriver-cache
ACTIONLINT_IMAGE := rhysd/actionlint:1.7.12@sha256:b1934ee5f1c509618f2508e6eb47ee0d3520686341fec936f3b79331f9315667
OUTPUT_DIR := $(CURDIR)/.output
RUN := docker run --rm --init --volume "$(OUTPUT_DIR):/app/.output" $(IMAGE)
BROWSER_RUN := docker run --rm --init --security-opt seccomp=unconfined --volume "$(CURDIR)/test-results:/app/test-results" --volume "$(BROWSER_CACHE_VOLUME):/webdriver-cache" $(BROWSER_IMAGE)

image:
	@mkdir -p "$(OUTPUT_DIR)"
	docker build --target test --tag $(IMAGE) .

browser-image:
	@mkdir -p "$(CURDIR)/test-results"
	docker build --target browser-test --tag $(BROWSER_IMAGE) .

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

workflow-lint:
	docker run --rm --volume "$(CURDIR):/repo" --workdir /repo $(ACTIONLINT_IMAGE) -color

shell: image
	$(RUN) sh

clean:
	-docker image rm $(IMAGE) $(IMAGE)-verified $(BROWSER_IMAGE)
	-docker volume rm $(BROWSER_CACHE_VOLUME)
