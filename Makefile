.PHONY: image verify check test typecheck build package shell clean

IMAGE ?= chgk-preliminary-rating-test
OUTPUT_DIR := $(CURDIR)/.output
RUN := docker run --rm --init --volume "$(OUTPUT_DIR):/app/.output" $(IMAGE)

image:
	@mkdir -p "$(OUTPUT_DIR)"
	docker build --target test --tag $(IMAGE) .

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

shell: image
	$(RUN) sh

clean:
	-docker image rm $(IMAGE) $(IMAGE)-verified
