export const consumerAck=(seq,kind,outcome)=>({error:null,data:{seq,kind,status:'delivered',outcome,replayed:false}});
