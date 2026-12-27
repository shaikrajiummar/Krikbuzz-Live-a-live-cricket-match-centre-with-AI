import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { api } from './api'
type User={id:string;email:string;name:string;role:'FAN'|'ADMIN'}
type Result={ok:true;user:User}|{ok:false;error:string}
type AuthValue={user:User|null;login:(body:{email:string;password:string})=>Promise<Result>;signup:(body:{name:string;email:string;password:string})=>Promise<Result>;logout:()=>void}
const AuthContext=createContext<AuthValue|null>(null)
const sessionKey='krikbuzz-session'
function readUser():User|null{try{const session=JSON.parse(localStorage.getItem(sessionKey)??'null') as {token?:unknown;user?:unknown}|null;if(session&&typeof session.token==='string'&&session.token&&session.user&&typeof session.user==='object'){const user=session.user as Partial<User>;if(typeof user.id==='string'&&typeof user.email==='string'&&typeof user.name==='string'&&(user.role==='FAN'||user.role==='ADMIN'))return user as User}const token=localStorage.getItem('krikbuzz-token');const legacy=JSON.parse(localStorage.getItem('krikbuzz-user')??'null') as Partial<User>|null;return token&&legacy&&typeof legacy.id==='string'&&typeof legacy.email==='string'&&typeof legacy.name==='string'&&(legacy.role==='FAN'||legacy.role==='ADMIN')?legacy as User:null}catch{return null}}
export function AuthProvider({children}:{children:ReactNode}){
 const [user,setUser]=useState<User|null>(readUser)
 useEffect(()=>{const sync=(event:StorageEvent)=>{if(event.key===null||event.key===sessionKey||event.key==='krikbuzz-token'||event.key==='krikbuzz-user')setUser(readUser())};window.addEventListener('storage',sync);return()=>window.removeEventListener('storage',sync)},[])
 async function authenticate(path:string,body:object):Promise<Result>{try{const data=await api.post<{token:string;user:User}>(`/auth/${path}`,body);localStorage.setItem(sessionKey,JSON.stringify({token:data.token,user:data.user}));localStorage.removeItem('krikbuzz-token');localStorage.removeItem('krikbuzz-user');setUser(data.user);return{ok:true,user:data.user}}catch(error){return{ok:false,error:error instanceof Error?error.message:'Unable to sign in.'}}}
 function logout(){localStorage.removeItem(sessionKey);localStorage.removeItem('krikbuzz-token');localStorage.removeItem('krikbuzz-user');setUser(null)}
 return <AuthContext.Provider value={{user,login:body=>authenticate('login',body),signup:body=>authenticate('signup',body),logout}}>{children}</AuthContext.Provider>
}
export function useAuth(){const value=useContext(AuthContext);if(!value)throw new Error('useAuth must be used within AuthProvider');return value}
