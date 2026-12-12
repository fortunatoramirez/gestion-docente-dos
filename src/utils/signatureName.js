// The faculty catalog stores both surnames before the given names.
function signatureName(fullName) {
  const tokens=String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (tokens.length<2) return tokens.join(' ');
  if (tokens.length===2) return [tokens[1],tokens[0]].join(' ');
  const particles=new Set(['DE','DEL','LA','LAS','LOS','DA','DAS','DO','DOS','VAN','VON']);
  function surnameEnd(start) {
    let end=start;
    while (end<tokens.length && (particles.has(tokens[end].toUpperCase()) || /^[A-Z]\.$/i.test(tokens[end]))) end++;
    return Math.min(end+1,tokens.length);
  }
  const split=surnameEnd(surnameEnd(0));
  if (split>=tokens.length) return tokens.join(' ');
  return [...tokens.slice(split),...tokens.slice(0,split)].join(' ');
}
module.exports=signatureName;
