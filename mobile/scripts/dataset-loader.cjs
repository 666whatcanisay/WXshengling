module.exports=function(source){
  if(!source.includes('return eval(str);'))throw new Error('Mor dataset parser changed; inspect compatibility fix');
  return source.replace('return eval(str);', `if (str === '$.undefined()') return undefined;
    if (str === '$.nul()') return null;
    return JSON.parse(str.slice(8, -1));`);
};
