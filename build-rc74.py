#!/usr/bin/env python3
"""Builds rc74. Needs zig 0.13+, ANDROID_NDK_HOME, ANDROID_JAR, ANDROID_BUILD_TOOLS, a JDK and GEMDAW_KEYSTORE*."""
import glob, os, shutil, subprocess, zipfile

os.chdir(os.path.dirname(os.path.abspath(__file__)))
env = os.environ
ndk = glob.glob(env["ANDROID_NDK_HOME"] + "/toolchains/llvm/prebuilt/*/bin")[0]
jar, bt = env["ANDROID_JAR"], env["ANDROID_BUILD_TOOLS"]

def run(*a):
    subprocess.run(a, check=True)

shutil.rmtree("out", ignore_errors=True)
os.makedirs("out/classes")
for abi, zig, clang in (("arm64-v8a", "aarch64-linux-android", "aarch64-linux-android26-clang"),
                        ("armeabi-v7a", "arm-linux-android", "armv7a-linux-androideabi26-clang")):
    os.makedirs(f"out/lib/{abi}")
    obj = f"out/gui-{abi}.o"
    run("zig", "build-obj", "native/rc74/gui.zig", "-target", zig, "-O", "ReleaseSmall", "-fPIC", "-fcompiler-rt", "-fsingle-threaded", f"-femit-bin={obj}")
    run(f"{ndk}/{clang}", "-shared", "-fPIC", "-O3", "-Wall", "native/rc74/engine.c", obj,
        "-o", f"out/lib/{abi}/librc74.so", "-lm", "-Wl,-z,max-page-size=16384")

run("javac", "--release", "8", "-encoding", "utf-8", "-cp", jar, "-d", "out/classes",
    "src/com/mrgemstar/daw/Main.java")
run(f"{bt}/d8", "--lib", jar, "--min-api", "26", "--output", "out", *glob.glob("out/classes/**/*.class", recursive=True))
run(f"{bt}/aapt", "package", "-f", "-M", "AndroidManifest.xml", "-S", "res", "-I", jar,
    "--min-sdk-version", "26", "--target-sdk-version", "34",
    "--version-code", "74", "--version-name", "1.0.0.0-rc74", "-F", "out/u.apk")
with zipfile.ZipFile("out/u.apk", "a", zipfile.ZIP_STORED) as z:
    z.write("out/classes.dex", "classes.dex")
    for f in glob.glob("assets/samples/*.wav"):
        z.write(f, f)
    for f in glob.glob("out/lib/*/*.so"):
        z.write(f, f[4:])
run(f"{bt}/zipalign", "-f", "-p", "4", "out/u.apk", "out/a.apk")
run(f"{bt}/apksigner", "sign", "--ks", env.get("GEMDAW_KEYSTORE", "GemDAW-release.keystore"),
    "--ks-pass", "env:GEMDAW_KEYSTORE_PASSWORD", "--ks-key-alias", env.get("GEMDAW_KEY_ALIAS", "k"),
    "--key-pass", "env:GEMDAW_KEY_PASSWORD", "--out", "GemDAW-rc74.apk", "out/a.apk")
