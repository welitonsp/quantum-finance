import { expect,it,vi } from 'vitest';
import { records } from './records';
const mock = vi.hoisted(()=>({ getUser:vi.fn(),abortSignal:vi.fn() }));
vi.mock('../../shared/api/supabase/client',()=>({getSupabase:()=>({auth:mock,rpc:()=>mock})}));
const session = (id:string)=>({ data:{user:{id}},error:null });
it('descarta a consulta se a conta mudou entre a leitura e a entrega', async()=>{
  mock.getUser.mockResolvedValueOnce(session('a')).mockResolvedValueOnce(session('b'));
  mock.abortSignal.mockResolvedValueOnce({data:[],count:0,error:null});
  await expect(records('a',new AbortController().signal).bills()).rejects.toThrow('session');
});
it('não interpreta página truncada como saldo zero',async()=>{
  mock.getUser.mockResolvedValueOnce(session('a'));
  mock.abortSignal.mockResolvedValueOnce({data:[],count:1,error:null});
  await expect(records('a',new AbortController().signal).bills()).rejects.toThrow('incomplete');
});
it('não inicia leitura após cancelamento',async()=>{
  mock.getUser.mockClear();
  await expect(records('a',AbortSignal.abort()).bills()).rejects.toThrow('inactive');
  expect(mock.getUser).not.toHaveBeenCalled();
});
