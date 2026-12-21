import { expect, test } from 'vitest';
import { compareText } from './compareText';

test('ties, ends and circular boundaries',()=>{
  expect(compareText('ABAB','AB',1,1,false)[0]).toMatchObject({count:2,start:0,end:2});
  expect(compareText('ABCD','DAB',0,0,false)).toEqual([]);
  expect(compareText('ABCD','DAB',0,0,true)[0]).toMatchObject({start:3,end:2,count:1});
  expect(compareText('ABCD','ABCDAB',0,0,true)).toEqual([]);
});

test('gap bases and substitutions are independent',()=>{
  expect(compareText('ABCDEFG','ABXYDEFG',0,1,false)).toEqual([]);
  expect(compareText('ABCDEFG','ABXYDEFG',1,1,false)[0]).toMatchObject({errors:1,gaps:1});
  expect(compareText('ABCDEFG','ABDEFG',0,1,false)[0]).toMatchObject({query:'AB-DEFG',gaps:1});
  expect(compareText('ABCDEFG','ABXYCDEFG',0,1,false)).toEqual([]);
  expect(compareText('ABCDEFG','ABXYCDEFG',0,2,false)[0]).toMatchObject({reference:'AB--CDEFG',gaps:2});
});
