"""Poczatek gotowej paczki (akubetlab.spec). Bez argumentow uruchamia program, z argumentem zbiera dane jak collect.py."""
import sys

if len(sys.argv) > 1:
    import collect
    sys.exit(collect.main(sys.argv[1:]))
import api
api.main()
