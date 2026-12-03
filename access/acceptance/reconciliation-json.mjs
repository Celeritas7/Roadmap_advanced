import ts from 'typescript';

// D3 needs exact PostgreSQL jsonb text, including integers outside JavaScript's
// safe range. Keep the reviewed D2E parser unchanged. This small adapter uses
// the already locked TypeScript parser only for source ranges and structure;
// JSON.parse validates strict JSON syntax and its converted values are discarded.
// No digest, canonical JSON or database provenance is manufactured here.
export const RECONCILIATION_JSON_LIMITS=Object.freeze({bytes:1048576,depth:64,nodes:100000});
const invalid=()=>{throw new Error('Invalid bounded raw JSON')};
const bytes=value=>new TextEncoder().encode(value).byteLength;

export function parseReconciliationJson(text){
 if(typeof text!=='string'||!text.length||text!==text.trim()||text.length>RECONCILIATION_JSON_LIMITS.bytes||bytes(text)>RECONCILIATION_JSON_LIMITS.bytes)invalid();
 // Bound nesting and token count before either parser allocates an AST. This
 // scan does not try to accept grammar; the strict parser below does that.
 let depth=0,nodes=0,inString=false,escaped=false,primitive=false;
 const count=()=>{if(++nodes>RECONCILIATION_JSON_LIMITS.nodes)invalid()};
 for(const ch of text){
  if(inString){if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch==='"')inString=false;continue}
  if(ch==='"'){count();inString=true;primitive=false}
  else if(ch==='{'||ch==='['){count();primitive=false;if(++depth>RECONCILIATION_JSON_LIMITS.depth)invalid()}
  else if(ch==='}'||ch===']'){depth--;primitive=false}
  else if(/[\s,:]/u.test(ch))primitive=false;
  else if(!primitive){count();primitive=true}
 }
 try{JSON.parse(text)}catch{invalid()}
 const source=ts.parseJsonText('reconciliation-row.json',text);
 if(source.parseDiagnostics.length||source.statements.length!==1||!ts.isExpressionStatement(source.statements[0]))invalid();
 nodes=0;
 function visit(node,level=1){
  const container=ts.isObjectLiteralExpression(node)||ts.isArrayLiteralExpression(node);
  if(level>RECONCILIATION_JSON_LIMITS.depth+(container?0:1)||++nodes>RECONCILIATION_JSON_LIMITS.nodes)invalid();
  const raw=text.slice(node.getStart(source),node.end);
  if(ts.isObjectLiteralExpression(node)){
   const fields=new Map();
   for(const property of node.properties){
    if(!ts.isPropertyAssignment(property)||!ts.isStringLiteral(property.name)||fields.has(property.name.text))invalid();
    fields.set(property.name.text,visit(property.initializer,level+1));
   }
   return {kind:'object',raw,fields};
  }
  if(ts.isArrayLiteralExpression(node))return {kind:'array',raw,items:node.elements.map(item=>visit(item,level+1))};
  if(ts.isStringLiteral(node))return {kind:'string',raw,value:node.text};
  if(node.kind===ts.SyntaxKind.NullKeyword)return {kind:'null',raw};
  if(node.kind===ts.SyntaxKind.TrueKeyword||node.kind===ts.SyntaxKind.FalseKeyword)return {kind:'boolean',raw};
  if((ts.isNumericLiteral(node)||ts.isPrefixUnaryExpression(node)&&node.operator===ts.SyntaxKind.MinusToken&&ts.isNumericLiteral(node.operand))&&
   /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(raw))return {kind:'number',raw};
  invalid();
 }
 return visit(source.statements[0].expression);
}
