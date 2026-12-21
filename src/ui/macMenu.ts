import {useEffect,useRef,useState} from 'react';
import type {Menu as Commands,Command} from './commands';
import type {MenuOptions, MenuItem, CheckMenuItem} from '@tauri-apps/api/menu';

type NativeItems=NonNullable<MenuOptions['items']>;
const separator={item:'Separator'} as const;
const enabled=(cmd:Command)=>!!cmd.run&&cmd.enabled!==false;

// Keep native handles for the life of the window. Selection changes only update
// affected menu items, never rebuild the menu or capture old command handlers.
async function install(latest:{current:Commands[]}){
  const {Menu,Submenu,MenuItem,CheckMenuItem}=await import('@tauri-apps/api/menu');
  const handles=new Map<string,{item:MenuItem|CheckMenuItem;previous:Command}>();
  const settings=(section:string)=>window.dispatchEvent(new CustomEvent('ligate-settings',{detail:section}));
  const app=await Submenu.new({text:'Ligate',items:[
    {item:{About:null}},separator,
    {text:'Settings…',accelerator:'Cmd+Comma',action:()=>settings('General')},separator,
    {item:'Services'},separator,{item:'Hide'},{item:'HideOthers'},{item:'ShowAll'},separator,{item:'Quit'}
  ]});
  const groups=await Promise.all(latest.current.filter(m=>m.title!=='Help').map(async group=>{
    const items:NativeItems=[];
    for(const cmd of group.items){
      if(!cmd.run&&cmd.id!=='file.save')continue;
      if(cmd.separatorBefore&&items.length)items.push(separator);
      if(cmd.id==='edit.copy'){
        // Let WebKit deliver real clipboard events to the focused editor.
        items.push(separator,{item:'Cut'},{item:'Copy'},{item:'Paste'});
        continue;
      }
      // Leave text-editing accelerators with the focused editor, including
      // Cmd+K for links, Cmd+A for bases and Cmd+Z for notebook history.
      const shortcut=cmd.id.startsWith('edit.')||cmd.id==='tool.palette'?undefined:cmd.shortcut;
      const options={
        id:cmd.id,text:cmd.label,enabled:enabled(cmd),accelerator:shortcut?.replace('Mod+','Cmd+'),
        action:()=>{
          const live=latest.current.flatMap(m=>m.items).find(c=>c.id===cmd.id);
          if(live&&enabled(live)&&!document.querySelector('[role="dialog"],dialog[open]'))live.run?.();
        }
      };
      const item=cmd.checked===undefined?await MenuItem.new(options):await CheckMenuItem.new({...options,checked:cmd.checked});
      handles.set(cmd.id,{item,previous:cmd});
      items.push(item);
    }
    return Submenu.new({text:group.title,items});
  }));
  const windowMenu=await Submenu.new({text:'Window',items:[
    {item:'Minimize'},{item:'Maximize'},separator,{item:'BringAllToFront'}
  ]});
  const help=await Submenu.new({text:'Help',items:[
    {text:'Keyboard Shortcuts',action:()=>settings('Shortcuts')}
  ]});
  const menu=await Menu.new({items:[app,...groups,windowMenu,help]});
  const previous=await menu.setAsAppMenu();
  void previous?.close().catch(console.warn);
  void windowMenu.setAsWindowsMenuForNSApp().catch(console.warn);
  void help.setAsHelpMenuForNSApp().catch(console.warn);
  return async function sync(){
    const changes:Promise<void>[]=[];
    for(const group of latest.current)for(const cmd of group.items){
      const handle=handles.get(cmd.id);
      if(!handle)continue;
      const {item,previous}=handle;
      if(enabled(cmd)!==enabled(previous))changes.push(item.setEnabled(enabled(cmd)));
      if(cmd.label!==previous.label)changes.push(item.setText(cmd.label));
      if(cmd.checked!==previous.checked&&item instanceof CheckMenuItem)changes.push(item.setChecked(!!cmd.checked));
      handle.previous=cmd;
    }
    await Promise.all(changes);
  };
}

export function useMacMenu(menus:Commands[]){
  const latest=useRef(menus);
  const [ready,setReady]=useState(false);
  const setup=useRef<ReturnType<typeof install>|null>(null);
  useEffect(()=>{
    latest.current=menus;
    if(!navigator.platform.startsWith('Mac')||!('__TAURI_INTERNALS__' in window))return;
    let cancelled=false;
    setup.current??=install(latest);
    void setup.current.then(async sync=>{
      if(cancelled)return;
      await sync();
      if(!cancelled)setReady(true);
    }).catch(error=>{
      if(!cancelled){
        console.warn('Native menu unavailable. Keeping the window menu.',error);
        setReady(false);
      }
    });
    return ()=>{cancelled=true;};
  },[menus]);
  return ready;
}
