// Deliberately one-way for the lifetime of the document. Review does not
// reopen the native writers or run old queues on exit.
let held=false,inFlight=0
export const nativeReviewHeld=()=>held
export function beginNativeReview(){
 if(inFlight!==0)throw Error('Wait for current native requests to finish before entering mirror review.')
 held=true
}
export function nativeRequest(){
 if(held)throw Error('Native editing and reads are paused during mirror review. Reload to return.')
 inFlight++
 let ended=false
 return ()=>{if(!ended){ended=true;inFlight--}}
}
