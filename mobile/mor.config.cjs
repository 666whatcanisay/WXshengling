module.exports = {
  webpackChain(chain) {
    chain.module.rule('forest-js-auto').test(/\.m?js$/).type('javascript/auto').resolve.set('fullySpecified', false);
    chain.module.rule('forest-dataset').test(/[\\/]runtime-web[\\/]lib[\\/]runtime[\\/]dsl[\\/]attribute-value\.js$/)
      .use('forest-dataset').loader(require('node:path').resolve(__dirname, 'scripts/dataset-loader.cjs'));
    chain.module.rule('forest-textarea').test(/[\\/]runtime-web[\\/]lib[\\/]components[\\/]src[\\/]form[\\/]textarea\.js$/)
      .use('forest-textarea').loader(require('node:path').resolve(__dirname, 'scripts/textarea-loader.cjs'));
  },
  name: 'android', sourceType: 'wechat', target: 'web',
  compileType: 'miniprogram', compileMode: 'bundle',
  srcPath: './build/mirror', outputPath: './dist',
  define: { __FOREST_API_URL__: process.env.FOREST_API_URL || 'https://47.112.222.105/api' },
  web: {
    publicPath: '/', styleScope: true, responsiveRootFontSize: 16,
    appConfig: { nav: { statusBarHeight: '0px', titleBarHeight: '48px' } },
    showHeader: true, showBack: ['pages/goal-detail/goal-detail','pages/growth/growth','pages/achievements/achievements','pages/forest-steward/forest-steward','pages/ai-config/ai-config','pages/growth-report/growth-report','pages/feedback/feedback','pages/emotion/emotion','pages/record/record','pages/stats/stats','pages/admin/admin','pages/pet-preview/pet-preview','pet-art/gallery/index'],
    // Capacitor handles real status/cutout/navigation insets natively. Do not
    // draw the Mor page header into those areas or reserve guessed CSS pixels.
    htmlOptions: { title: 'AI自律森林', meta: { viewport: 'width=device-width, initial-scale=1, viewport-fit=contain' } },
  },
};
