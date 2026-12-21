import {test,expect,type Page} from '@playwright/test';

// Exercise the Tauri JS API through its IPC boundary on Linux CI.
async function mac(page:Page,mode:'desktop'|'browser'|'failed'){
  await page.addInitScript(mode=>{
    Object.defineProperty(navigator,'platform',{value:'MacIntel'});
    if(mode==='browser')return;
    let id=0;
    const labels:string[]=[];
    const actions:Record<string,()=>void>={};
    const updates:string[]=[];
    Object.assign(window,{labels,actions,updates,__TAURI_INTERNALS__:{
      transformCallback:()=>++id,
      invoke:async(command:string,args:any)=>{
        if(mode==='failed')throw Error('Menu unavailable');
        if(command==='plugin:menu|new'){
          const opts=args.options;
          if(args.kind==='Submenu')labels.push(opts.text);
          actions[opts.text]=()=>args.handler.onmessage(opts.id);
          for(const child of opts.items??[]){
            if(child.handler)actions[child.text]=()=>child.handler.onmessage(child.id);
          }
          return [++id,opts.id??String(id)];
        }
        updates.push(command);
        return null;
      }
    }});
  },mode);
  await page.goto('/');
}

test('Mac desktop replaces the window menu and keeps native commands live',async({page})=>{
  await mac(page,'desktop');
  await page.getByRole('button',{name:'Settings',exact:true}).waitFor();
  await expect(page.getByRole('menubar')).toHaveCount(0);
  const titles=await page.evaluate(()=>(window as any).labels);
  expect(titles).toEqual(expect.arrayContaining(['Ligate','File','Edit','View','Window','Help','Sequence']));
  expect(new Set(titles).size).toBe(titles.length);
  const choose=(label:string)=>page.evaluate(label=>(window as any).actions[label](),label);
  await choose('Settings…');
  await page.getByLabel('Close settings').click();
  await choose('Linear Map');
  await expect(page.getByRole('img',{name:/Linear map of/})).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>(window as any).updates)).toContain('plugin:menu|set_checked');
  await choose('New Notebook Entry');
  await page.getByLabel('Entry title').fill('Native menu');
  const saved=page.waitForEvent('download');
  await choose('Save');
  expect((await saved).suggestedFilename()).toBe('Native menu.ligatenote');
});

for(const mode of ['browser','failed'] as const)test('Mac keeps in-window commands in '+mode+' mode',async({page})=>{
  await mac(page,mode);
  await page.getByRole('menuitem',{name:'File',exact:true}).click();
  await page.getByRole('menuitem',{name:/New Notebook Entry/}).click();
  await expect(page.getByLabel('Entry title')).toBeVisible();
});
