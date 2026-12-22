#!/usr/bin/env python3
"""Build rc74 for Android. Requires Zig 0.13.x, Android NDK, JDK and Android build-tools."""
import glob
import os
import shutil
import subprocess
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
os.chdir(ROOT)
env = os.environ

def required(name):
    value = env.get(name)
    if not value:
        raise SystemExit(f"Missing required environment variable: {name}")
    return value

def run(*args):
    print("+", " ".join(map(str, args)), flush=True)
    subprocess.run(list(map(str, args)), check=True)

ndk_root = Path(required("ANDROID_NDK_HOME"))
prebuilt = sorted((ndk_root / "toolchains/llvm/prebuilt").glob("*/bin"))
if not prebuilt:
    raise SystemExit(f"No NDK LLVM toolchain found under {ndk_root}")
ndk_bin = prebuilt[0]
jar = Path(required("ANDROID_JAR"))
bt = Path(required("ANDROID_BUILD_TOOLS"))
for path in (jar, bt / "d8", bt / "aapt", bt / "zipalign", bt / "apksigner"):
    if not path.exists():
        raise SystemExit(f"Required Android build tool not found: {path}")
for name in ("GEMDAW_KEYSTORE_PASSWORD", "GEMDAW_KEY_PASSWORD"):
    required(name)
keystore = Path(env.get("GEMDAW_KEYSTORE", "GemDAW-release.keystore"))
if not keystore.is_file():
    raise SystemExit(f"Keystore does not exist: {keystore}")

shutil.rmtree("out", ignore_errors=True)
Path("out/classes").mkdir(parents=True)
# Zig and NDK Clang must target the same Android ABI/API level.
targets = (
    ("arm64-v8a", "aarch64-linux-android", "aarch64-linux-android26-clang"),
    ("armeabi-v7a", "arm-linux-android", "armv7a-linux-androideabi26-clang"),
)
for abi, zig_target, clang_name in targets:
    libdir = Path("out/lib") / abi
    libdir.mkdir(parents=True)
    obj = Path("out") / f"gui-{abi}.o"
    gem_objects = []
    run("zig", "build-obj", "native/rc74/gui.zig", "-target", zig_target,
        "-O", "ReleaseSmall", "-fPIC", "-fcompiler-rt", "-fsingle-threaded",
        f"-femit-bin={obj}")
    for unit in range(1, 5):
        gem_obj = Path("out") / f"gem-{abi}-{unit}.o"
        renames = [
            f"-Dgem_{symbol}=gem_{symbol}_{unit}"
            for symbol in ("init", "set", "apply", "process", "l", "r")
        ]
        run(ndk_bin / clang_name, "-c", "-std=c11", "-O3", "-fPIC",
            "-DGEM_UNIT=" + str(unit), *renames, "native/gem.c", "-o", gem_obj)
        gem_objects.append(gem_obj)
    blood_obj = Path("out") / f"gem-blood-{abi}.o"
    blood_renames = [
        f"-Dgem_{symbol}=gem_blood_{symbol}"
        for symbol in ("init", "set", "apply", "process", "l", "r")
    ]
    run(ndk_bin / clang_name, "-c", "-std=c11", "-O3", "-fPIC",
        *blood_renames, "native/gem_blood.c", "-o", blood_obj)
    gem_objects.append(blood_obj)
    run(ndk_bin / clang_name, "-shared", "-fPIC", "-O3", "-Wall", "-Wextra",
        "-Werror=implicit-function-declaration", "-D_FORTIFY_SOURCE=2",
        "native/rc74/engine.c", "native/rc74/gem_dsp_jni.c", obj, *gem_objects,
        "-o", libdir / "librc74.so", "-lm",
        "-Wl,--no-undefined", "-Wl,-z,max-page-size=16384")

run("javac", "--release", "8", "-encoding", "utf-8", "-cp", jar,
    "-d", "out/classes", "src/com/mrgemstar/daw/Main.java")
classes = sorted(str(p) for p in Path("out/classes").rglob("*.class"))
if not classes:
    raise SystemExit("javac produced no class files")
run(bt / "d8", "--lib", jar, "--min-api", "26", "--output", "out", *classes)
run(bt / "aapt", "package", "-f", "-M", "AndroidManifest.xml", "-S", "res", "-I", jar,
    "--min-sdk-version", "26", "--target-sdk-version", "35",
    "--version-code", "74", "--version-name", "1.0.0.0-rc74", "-F", "out/u.apk")
with zipfile.ZipFile("out/u.apk", "a", zipfile.ZIP_STORED) as apk:
    apk.write("out/classes.dex", "classes.dex")
    for path in sorted(Path("assets/samples").glob("*.wav")):
        apk.write(path, path.as_posix())
    for path in sorted(Path("out/lib").glob("*/*.so")):
        apk.write(path, path.relative_to("out").as_posix())
run(bt / "zipalign", "-f", "-p", "4", "out/u.apk", "out/a.apk")
run(bt / "apksigner", "sign", "--ks", keystore,
    "--ks-pass", "env:GEMDAW_KEYSTORE_PASSWORD",
    "--ks-key-alias", env.get("GEMDAW_KEY_ALIAS", "k"),
    "--key-pass", "env:GEMDAW_KEY_PASSWORD", "--out", "GemDAW-rc74.apk", "out/a.apk")