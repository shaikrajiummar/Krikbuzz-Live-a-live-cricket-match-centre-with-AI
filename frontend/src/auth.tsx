import { createContext, useContext, useState } from 'react'
import type { ReactNode } from 'react'
import { api } from './api'
type User={id:string;email:string;name:string;role:'FAN'|'ADMIN'}
type Result={ok:true;user:User}|{ok:false;error:string}
type AuthValue={user:User|null;login:(body:{email:string;password:string})=>Promise<Result>;signup:(body:{name:string;email:string;password:string})=>Promise<Result>;logout:()=>void}
const AuthContext=createContext<AuthValue|null>(null)
function readUser():User|null{try{const raw=localStorage.getItem('krikbuzz-user');return raw?JSON.parse(raw) as User:null}catch{return null}}
export function AuthProvider({children}:{children:ReactNode}){
 const [user,setUser]=useState<User|null>(readUser)
 async function authenticate(path:string,body:object):Promise<Result>{try{const data=await api.post<{token:string;user:User}>(`/auth/${path}`,body);localStorage.setItem('krikbuzz-token',data.token);localStorage.setItem('krikbuzz-user',JSON.stringify(data.user));setUser(data.user);return{ok:true,user:data.user}}catch(error){return{ok:false,error:error instanceof Error?error.message:'Unable to sign in.'}}}
 function logout(){localStorage.removeItem('krikbuzz-token');localStorage.removeItem('krikbuzz-user');setUser(null)}
 return <AuthContext.Provider value={{user,login:body=>authenticate('login',body),signup:body=>authenticate('signup',body),logout}}>{children}</AuthContext.Provider>
}
export function useAuth(){const value=useContext(AuthContext);if(!value)throw new Error('useAuth must be used within AuthProvider');return value}
