import uni from '@dcloudio/vite-plugin-uni'
import { defineConfig } from 'vite'

/**
 * HBuilderX 原生工程本身不需要这个文件（IDE 会注入等价配置）。
 * 这里保留一份，用于命令行编译验证：
 *   UNI_INPUT_DIR=$PWD UNI_PLATFORM=h5 node <HBuilderX>/plugins/uniapp-cli-vite/node_modules/@dcloudio/vite-plugin-uni/bin/uni.js build -p h5
 */
export default defineConfig({
  plugins: [uni()],
  resolve: {
    alias: [
      { find: /^vue$/, replacement: '@dcloudio/uni-h5-vue' },
    ],
  },
})
