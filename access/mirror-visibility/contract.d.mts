export const protocol:string;
export const route:string;
export type VisibilityRecord=Readonly<{task_id:string;title:string;done:boolean;updated_at:string;state:'linked'|'link-review'|'unlinked-review';link_count:number;link_id:string|null;source_seq:string|null}>;
export type Visibility=Readonly<{protocol:string;owner_id:string;complete:true;scope:string;task_count:number;link_count:number;unmatched_link_count:number;records:readonly VisibilityRecord[];productionQualified:false;admissionEnabled:false;mutationAllowed:false}>;
export function parseVisibility(reply:unknown,owner:string):Visibility;
export function selectVisibility(report:Visibility,mode?:'all'|'linked'|'review'):readonly VisibilityRecord[];
