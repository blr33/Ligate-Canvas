import {createContext,useContext,type ReactNode} from 'react';
import type {Primer} from '../core/types';

export const RepositoryContext=createContext<{selector:ReactNode;location:(p:Primer)=>string}>({
  selector:null,location:()=> 'Sequence only',
});

export function RepositoryDestination({enabled=true}:{enabled?:boolean}){
  const {selector}=useContext(RepositoryContext);
  return <div className="my-2 rounded bg-current/5 p-2 text-xs">
    {enabled?selector:'Sequence only · No repository copy'}
  </div>;
}

export function PrimerLocation({primer}:{primer:Primer}){
  const {location}=useContext(RepositoryContext);
  return <span className="break-all">{location(primer)}</span>;
}
