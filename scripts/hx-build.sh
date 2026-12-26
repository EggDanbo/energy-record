#!/usr/bin/env bash
# 油电记 · 命令行构建脚本（可选，HBuilderX 图形界面运行是首选）
#
# 用法：
#   ./scripts/hx-build.sh h5          → unpackage/dist/build/web
#   ./scripts/hx-build.sh mp-weixin   → unpackage/dist/build/mp-weixin
#
# 说明：本机 HBuilderX 的 CLI 依赖 /bin/ps，被系统策略拦截；这里直接调用
# HBuilderX 内置的 uni-app x 编译器，并借用其插件目录里的 node_modules。
# 编译器必须从 uniapp-cli-vite 插件目录启动，才会走页面级编译流水线。
set -euo pipefail

TARGET="${1:-h5}"
case "$TARGET" in
  h5)
    PLATFORM="h5"
    UTS_PLATFORM="web"
    OUT_SUBDIR="web"
    ;;
  mp-weixin)
    PLATFORM="mp-weixin"
    UTS_PLATFORM="mp-weixin"
    OUT_SUBDIR="mp-weixin"
    ;;
  *)
    echo "用法: $0 [h5|mp-weixin]" >&2
    exit 1
    ;;
esac

HX_APP="${HBUILDERX_APP:-/Applications/HBuilderX.app}"
HX_ROOT="$HX_APP/Contents/HBuilderX"
PLUGINS="$HX_ROOT/plugins"
CLI_DIR="$PLUGINS/uniapp-cli-vite"
NODE_BIN="$PLUGINS/node/node"
UNI_JS="$CLI_DIR/node_modules/@dcloudio/vite-plugin-uni/bin/uni.js"
HX_VERSION="${HX_VERSION:-5.34}"

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="$PROJECT_DIR/unpackage/dist/build/$OUT_SUBDIR"
CACHE_DIR="$PROJECT_DIR/unpackage/cache/.$PLATFORM"

if [ ! -x "$NODE_BIN" ] || [ ! -f "$UNI_JS" ]; then
  echo "未找到 HBuilderX 内置编译器：$HX_APP" >&2
  echo "请确认已安装 HBuilderX，或通过 HBUILDERX_APP 指定 .app 路径。" >&2
  exit 1
fi

# 命令行模式下从 HBuilderX 插件目录借用依赖（node_modules 不入库）
if [ ! -e "$PROJECT_DIR/node_modules/@dcloudio" ]; then
  echo "→ 初始化命令行编译依赖（软链 HBuilderX 插件依赖）"
  mkdir -p "$PROJECT_DIR/node_modules"
  for entry in "$CLI_DIR/node_modules"/*; do
    [ -e "$entry" ] || continue
    ln -sfn "$entry" "$PROJECT_DIR/node_modules/$(basename "$entry")"
  done
fi

mkdir -p "$OUT_DIR" "$CACHE_DIR" "$PROJECT_DIR/unpackage/cache/uts_cache"

HX_PLUGIN_PATHS="{\"compile-dart-sass\":\"$PLUGINS/compile-dart-sass\",\"uniapp-cli-vite\":\"$PLUGINS/uniapp-cli-vite\",\"uniapp-uts-v1\":\"$PLUGINS/uniapp-uts-v1\",\"hbuilderx-language-services\":\"$PLUGINS/hbuilderx-language-services\",\"uni_helpers\":\"$PLUGINS/uni_helpers\"}"
RULES_PATH="$HOME/Library/Application Support/HBuilder X/extensions/uniapp-extension/compiler/$HX_VERSION/rules.json"

echo "→ 构建 ${TARGET}（HBuilderX ${HX_VERSION} 内置编译器）"
echo "  输出：$OUT_DIR"

cd "$CLI_DIR"
env \
  NODE_ENV=production \
  NODE_SKIP_PLATFORM_CHECK=1 \
  HX_Version="$HX_VERSION" \
  HX_RUN_DEVICE_TYPE="$PLATFORM" \
  HX_PLUGIN_PATHS="$HX_PLUGIN_PATHS" \
  UNI_HBUILDERX_LANGID=zh_CN \
  UNI_PLATFORM="$PLATFORM" \
  UNI_UTS_PLATFORM="$UTS_PLATFORM" \
  UNI_APPID=__UNI__ENERGYRECORD \
  UNI_INPUT_DIR="$PROJECT_DIR" \
  UNI_OUTPUT_DIR="$OUT_DIR" \
  UNI_APP_X_CACHE_DIR="$CACHE_DIR" \
  HX_DEPENDENCIES_DIR="$PROJECT_DIR/unpackage/cache/uts_cache" \
  UNI_COMPILER_VALIDATION_RULES_PATH="$RULES_PATH" \
  HBUILDER_EXTENSIONS_DIR="$PLUGINS" \
  HBUILDERX_DEFAULT_PROJECT_PATH="$HOME/Documents/HBuilderProjects" \
  "$NODE_BIN" --max-old-space-size=4096 --no-warnings "$UNI_JS" build -p "$PLATFORM"

if [ "$TARGET" = "mp-weixin" ]; then
  "$NODE_BIN" "$PROJECT_DIR/scripts/fix-mp-output.mjs" "$OUT_DIR"
fi

echo "✓ 构建完成：$OUT_DIR"
