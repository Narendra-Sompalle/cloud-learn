import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {createServer} from 'vite'
const vite=await createServer({configFile:new URL('../vite.config.ts',import.meta.url).pathname,server:{middlewareMode:true,hmr:false},appType:'custom'})
after(()=>vite.close())
const {LeaderboardTable}=await vite.ssrLoadModule('/src/Coins.tsx')
const {default:Avatar}=await vite.ssrLoadModule('/src/LearnerAvatar.tsx')
const {profileAvatarUrl}=await vite.ssrLoadModule('/src/api.ts')
const url='/api/v1/learner-profiles/'+'a'.repeat(32)+'/avatar?v=012345abcdef'
const render=(Component,props)=>renderToStaticMarkup(React.createElement(Component,props))
test('leaderboard rows display saved photos and initials with and without profile links',()=>{
  for(const linked of [true,false]){
    const html=render(LeaderboardTable,{rows:[{profile_key:'a'.repeat(32),display_name:'Alex Morgan',avatar_url:url,is_me:true,rank:1,score:100,level:'Bronze'},{display_name:'Jamie Chen',rank:2,score:50,level:'Bronze'}],onChallenge(){},showChallenge:false,...(linked?{onProfile(){}}:{})})
    assert.match(html,/src="\/api\/v1\/learner-profiles\/a{32}\/avatar/)
    assert.match(html,/Alex Morgan \(You\)/);assert.match(html,/>JC<\/span>/)
    assert.match(html,/loading="lazy"/);assert.match(html,/crossorigin="use-credentials"/)
  }
})
test('avatars reject external or active sources and use initials instead',()=>{
  assert.equal(profileAvatarUrl(url),url)
  for(const source of ['https://external.test/track.png','//external.test/photo','data:image/svg+xml;base64,evil','javascript:alert(1)','/api/v1/auth/logout']){
    assert.equal(profileAvatarUrl(source),undefined)
    const html=render(Avatar,{name:'Alex Morgan',imageUrl:source})
    assert.doesNotMatch(html,/<img/);assert.match(html,/>AM<\/span>/)
  }
})
