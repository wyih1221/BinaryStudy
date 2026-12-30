"""ASGI entry point used only by the local development launcher."""
from pathlib import Path

if __name__ == "__main__":
    # Timestamp-based pyc files can miss same-size saves within one second.
    import py_compile

    for module in ("main.py", "paper_selection.py"):
        py_compile.compile(module, doraise=True, invalidation_mode=py_compile.PycInvalidationMode.CHECKED_HASH)

import main

# A prompt edit must not advertise Python edits that have not been loaded yet.
_root = Path(main.__file__).parent
_code = (_root / "main.py").read_bytes()
_selection = (_root / "paper_selection.py").read_bytes()
_requirements = (_root / "requirements.txt").read_bytes()
_last = None


def refresh():
    global _last
    try:
        source = main._prompt_file.read_bytes()
        if source == _last:
            return
        _last = source
        revision = main.build_id(main.DEPENDENCIES, (_code, source, _selection, _requirements))
        if revision != main.BUILD_ID:
            main.install_prompts(source, revision)
    except (OSError, ValueError) as exc:
        main.logger.error("Keeping previous prompts: %s", exc)


async def app(scope, receive, send):
    if scope["type"] == "http":
        refresh()
    await main.app(scope, receive, send)


if __name__ == "__main__":
    import sys
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=int(sys.argv[1]), access_log=False)
