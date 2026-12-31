const assert = require('node:assert/strict');
const source=require('fs').readFileSync('App/web/index.html','utf8').split('<script>')[1].split('</script>')[0];
const posts=[],nodes={};
function node(){return {style:{},value:'',dataset:{},classList:{add(){},toggle(){},remove(){}},focus(){},appendChild(){},querySelector(){},querySelectorAll(){return []},setAttribute(){},addEventListener(){}}}
global.window={addEventListener(){},webkit:{messageHandlers:{qa:{postMessage(m){posts.push(structuredClone(m))}}}}};
global.document={getElementById(k){return nodes[k]??=node()},createElement:node,querySelectorAll(){return []},addEventListener(){}};
global.requestAnimationFrame=f=>f();
new Function(source)();
const q=window.QA
q.open({hotkey:'⌥Z',route:'auto',autoHide:true,focus:true,allowTyping:true,text:'x+2=5',hasKey:true})
const ask=posts.at(-1)
assert.equal(ask.type,'ask')
q.route({id:ask.id,label:'local',local:true})
q.delta({id:ask.id,text:'3'})
q.done({id:ask.id})
nodes['btn-settings'].onclick()
nodes.outside.onclick()
assert.equal(posts.at(-1).autoHide,false)
nodes.typing.onclick()
assert.equal(posts.at(-1).typingFocus,false)
nodes.plus.onclick()
assert.equal(posts.at(-1).zoom,105)
q.open({route:'auto',text:'second',allowTyping:true,hasKey:true})
assert.deepEqual(posts.at(-1).messages.map(m=>!!m.local),[true,true,false])
console.log('UI bridge OK')
