import {cp,readFile} from 'node:fs/promises'
import {join} from 'node:path'
// N1 only: validate source assumptions and replace the settings files in the
// ignored synthetic copy. Production source and the generic SDK stay untouched.
export async function preparePlaceSettings(stage){
 const dir=join(stage,'src/features/settings')
 const hook=await readFile(join(dir,'usePlacesDraft.ts'),'utf8')
 const tab=await readFile(join(dir,'PlacesTab.tsx'),'utf8')
 const modal=await readFile(join(dir,'SettingsModal.tsx'),'utf8')
 if(!hook.includes('await hub.hub.editPlace(id, patch)')||!hook.includes('await hub.hub.retirePlace(id)')||
  !hook.includes('await hub.hub.addPlace(label, cls)')||!tab.includes('draft.setOrder(arrayMove(')||
  !modal.includes('if (await places.save()) onClose()'))throw Error('Place settings source drift')
 for(const file of ['usePlacesDraft.ts','PlacesTab.tsx','SettingsModal.tsx'])
  await cp(new URL('./place-settings/'+file,import.meta.url),join(dir,file))
}
