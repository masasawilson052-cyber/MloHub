module.exports = function (api) {
  const appEnv = (process.env.EXPO_PUBLIC_APP_ENV || '').trim().toLowerCase();
  api.cache.using(() => appEnv || 'default');

  const isRealBuild = appEnv === 'staging' || appEnv === 'production';

  return {
    presets: ['babel-preset-expo'],
    plugins: isRealBuild ? [require('./lib/babel/stripDemoIdentifiersPlugin.cjs')] : [],
  };
};
