// Compare a whole string with a substring. Count substituted characters and
// individual gap characters independently. Keep the first example of a tie.
interface Match {
  start: number; end: number; errors: number; gaps: number; count: number;
  reference: string; query: string; marks: string;
}
export function compareText(text: string, pattern: string, errors: number, gaps: number, circular: boolean): Match[] {
  const n = text.length, m = pattern.length;
  if (!n || !m || m > n + gaps) return [];
  const haystack = circular ? text + text.slice(0,m+gaps-1) : text;
  let best: Match | undefined;
  let score = errors + gaps + 1;

  // Each exact match is optimal. Avoid building edit paths in the common case.
  if (m <= n) {
    let at = haystack.indexOf(pattern);
    while (at >= 0 && at < n) {
      if (best) best.count++;
      else best = {start:at,end:(at+m-1)%n+1,errors:0,gaps:0,count:1,
        reference:pattern,query:pattern,marks:'|'.repeat(m)};
      at = haystack.indexOf(pattern,at+1);
    }
  }
  if (best) return [best];
  if (!errors && !gaps) return [];

  // A valid path must contain one intact part when partitioned into
  // (errors + gaps + 1) nonempty parts. Test only starts it could cover.
  const candidates = new Set<number>();
  const width = Math.floor(m / score);
  if (!width) {
    for(let i=0;i<n;i++) candidates.add(i);
  } else {
    for(let i=0;i<score;i++) {
      const pos=i*width, piece=pattern.slice(pos,pos+width);
      for(let at=haystack.indexOf(piece);at>=0;at=haystack.indexOf(piece,at+1))
        for(let start=Math.max(0,at-pos-gaps);start<=Math.min(n-1,at-pos+gaps);start++) candidates.add(start);
    }
  }
  for (const start of [...candidates].sort((a,b)=>a-b)) {
    const stop = Math.min(start+n,haystack.length);
    if (stop-start < m-gaps) continue;
    let local: Match | undefined;
    const seen = new Set<string>();
    function walk(x:number,y:number,e:number,g:number,ref:string,q:string,marks:string) {
      if(e>errors || g>gaps || e+g>score || (local && e+g>=local.errors+local.gaps)) return;
      const key = [x,y,e,g].join(',');
      if(seen.has(key)) return;
      seen.add(key);
      const from=x;
      while(x<stop && y<m && haystack[x]===pattern[y]) { x++; y++; }
      const run=haystack.slice(from,x);
      ref+=run; q+=run; marks+='|'.repeat(run.length);
      if(y===m) {
        if(x>start) local={start,end:(x-1)%n+1,errors:e,gaps:g,count:1,reference:ref,query:q,marks};
        return;
      }
      if(x<stop && e<errors) walk(x+1,y+1,e+1,g,ref+haystack[x],q+pattern[y],marks+'×');
      if(g<gaps) {
        walk(x,y+1,e,g+1,ref+'-',q+pattern[y],marks+' ');
        if(x<stop && x>start) walk(x+1,y,e,g+1,ref+haystack[x],q+'-',marks+' ');
      }
    }
    walk(start,0,0,0,'','','');
    if(local) {
      const cost=local.errors+local.gaps;
      if(best && score===cost) best.count++;
      else {best=local;score=cost;}
    }
  }
  return best ? [best] : [];
}
