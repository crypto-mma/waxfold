.PHONY: start test lint-hygiene bench submit-check build-preview validate-solohost

start:
	node src/index.mjs

test:
	node --test test/*.test.mjs

lint-hygiene:
	node scripts/lint-hygiene.mjs

bench:
	node scripts/bench.mjs

submit-check:
	node scripts/submit-check.mjs --local

build-preview:
	node scripts/build-static-preview.mjs

validate-solohost:
	python3 /tmp/validate_api.py solohost
	python3 /tmp/validate_api.py --preview-env solohost
