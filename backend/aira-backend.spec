# PyInstaller spec for packaging Aira's FastAPI backend into a standalone Windows executable
# (no system Python required by end users; --onedir + console=False for fast, hidden startup).

from pathlib import Path

block_cipher = None
backend_root = Path(SPECPATH)

a = Analysis(
    [str(backend_root / "run.py")],
    pathex=[str(backend_root)],
    binaries=[],
    datas=[],
    hiddenimports=[
        "uvicorn.logging",
        "uvicorn.loops",
        "uvicorn.loops.auto",
        "uvicorn.protocols",
        "uvicorn.protocols.http",
        "uvicorn.protocols.http.auto",
        "uvicorn.protocols.http.h11_impl",
        "uvicorn.protocols.websockets",
        "uvicorn.protocols.websockets.auto",
        "uvicorn.lifespan",
        "uvicorn.lifespan.on",
        "uvicorn.lifespan.off",
        "app.main",
        "app.planner",
        "app.proactive",
        "app.tools",
        "app.providers.local_embedded_provider",
        "app.providers.openai_provider",
        "app.providers.gemini_provider",
        "app.providers.anthropic_provider",
        "app.providers.ollama_provider",
        "app.providers.openai_compatible_provider",
    ],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=["pytest", "_pytest", "tkinter", "unittest"],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="aira-backend",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name="aira-backend",
)
