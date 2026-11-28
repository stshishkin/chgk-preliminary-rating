.PHONY: image verify check test typecheck build package workflow-lint shell clean

IMAGE ?= chgk-preliminary-rating-test
ACTIONLINT_IMAGE := rhysd/actionlint:1.7.12@sha256:b1934ee5f1c509618f2508e6eb47ee0d3520686341fec936f3b79331f9315667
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

workflow-lint:
	docker run --rm --volume "$(CURDIR):/repo" --workdir /repo $(ACTIONLINT_IMAGE) -color

shell: image
	$(RUN) sh

clean:
	-docker image rm $(IMAGE) $(IMAGE)-verified
