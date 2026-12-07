// Small bridge used by the existing store's checkbox path. Opening a panel
// cannot prepare, publish, replay or change any task.
type Selection=Readonly<{taskId:string|null;busy:boolean}>
let state:Selection=Object.freeze({taskId:null,busy:false})
const listeners=new Set<()=>void>()
function publish(next:Selection){state=Object.freeze(next);for(const f of listeners)f()}
export const actionSelection=Object.freeze({
 snapshot:()=>state,
 subscribe(f:()=>void){listeners.add(f);return()=>{listeners.delete(f)}},
 open(taskId:string){if(state.busy)return;publish({taskId,busy:false})},
 close(){if(!state.busy)publish({taskId:null,busy:false})},
 begin(){if(state.busy||!state.taskId)throw Error('Finish the current action first.');publish({...state,busy:true})},
 end(){publish({...state,busy:false})},
 retire(){publish({taskId:null,busy:false})},
})
export function openMirrorAction(taskId:string){actionSelection.open(taskId)}
