import { MotionPressable as Pressable } from '@/components/Motion'
import { useState } from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { Icon } from '@/components/Icon'
import { PostAvatar, TagChips, community as c } from '@/components/community/CommunityUI'
import { RelativePostDate } from '@/components/community/RelativePostDate'
import type { DiscussionQuestion } from '@/services/api'
import { palette as p } from '@/theme/palette'

export function DiscussionPreview({ post, onOpen, onVote, voting, busy }: { post: DiscussionQuestion; onOpen: () => void; onVote: () => void; voting: boolean; busy: boolean }) {
  const date = new Date(post.created_at), [focused, setFocused] = useState(false)
  return <View style={[c.card, s.card]}>
    <Pressable feedback="none" testID="community-post-card" accessibilityRole="button" accessibilityLabel={post.title} accessibilityHint={`Open discussion by ${post.author_name || 'Learner'}, ${post.answer_count ?? 0} answers. Posted ${Number.isFinite(date.getTime()) ? date.toLocaleString() : 'date unavailable'}`} disabled={voting} onPress={onOpen} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} style={({ pressed }) => [StyleSheet.absoluteFill, s.openCard, pressed && s.pressed, focused && s.focused]}/>
    <View pointerEvents="box-none" style={s.row}>
      <View pointerEvents="box-none" style={s.scoreColumn}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Mark ${post.title} helpful`} accessibilityHint={post.is_owner ? 'You cannot vote on your own post' : 'Add or remove your Helpful vote'} accessibilityState={{ disabled: busy || post.is_owner, selected: Boolean(post.voted) }} aria-pressed={Boolean(post.voted)} disabled={busy || post.is_owner} onPress={onVote} style={({ pressed }) => [s.vote, post.voted && s.voted, post.is_owner && s.ownVote, pressed && c.pressed]}>
          {voting ? <ActivityIndicator size="small" color={p.primaryDark}/> : <><Icon name="heart" size={16} color={post.voted ? p.primaryDark : p.muted} filled={post.voted}/><Text style={[s.voteCount, post.voted && { color: p.primaryDark }]}>{post.votes ?? 0}</Text></>}
        </Pressable>
      </View>
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={c.grow}>
        <View style={s.heading}><Text numberOfLines={2} style={s.title}>{post.title}</Text><RelativePostDate value={post.created_at} style={s.date}/></View>
      </View>
    </View>
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={s.footer}>
      <View style={s.discussionMeta}>
        <View testID="community-post-replies" style={[s.answerBubble, post.answer_count > 0 && s.answeredBubble]}><Icon name="chat" size={12} color={post.answer_count > 0 ? p.success : p.muted}/><Text style={[s.answerCount, post.answer_count > 0 && { color: p.success }]}>{post.answer_count ?? 0}</Text></View>
        {post.tags?.length ? <View testID="community-post-tags" style={s.tags}><TagChips compact tags={post.tags.slice(0, 3)}/></View> : null}
      </View>
      <View testID="community-post-author" style={s.byline}><Text numberOfLines={1} style={s.author}>{post.author_name || 'Learner'}{post.is_owner ? ' · You' : ''}</Text><PostAvatar name={post.author_name} avatar={post.avatar_url} size={20}/></View>
    </View>
  </View>
}
const s = StyleSheet.create({
  card: { paddingVertical: 10, paddingHorizontal: 10, marginBottom: 7 }, openCard: { borderRadius: 17, outlineStyle: 'solid', outlineWidth: 0 }, pressed: { backgroundColor: '#F0F7FE' }, focused: { borderWidth: 2, borderColor: p.primary }, row: { flexDirection: 'row', alignItems: 'stretch', gap: 10 }, scoreColumn: { width: 42, alignItems: 'center', gap: 5 }, vote: { width: 42, minHeight: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center', gap: 3, backgroundColor: '#F1F6FB' }, voted: { backgroundColor: p.primarySoft }, ownVote: { backgroundColor: 'transparent' }, voteCount: { color: p.muted, fontSize: 11, lineHeight: 15, fontWeight: '600' }, answerBubble: { minHeight: 26, minWidth: 42, paddingHorizontal: 5, borderRadius: 13, borderWidth: 1, borderColor: p.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 }, answeredBubble: { backgroundColor: p.successSoft, borderColor: '#B9DFD0' }, answerCount: { color: p.muted, fontSize: 11, fontWeight: '600' }, heading: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 }, title: { flex: 1, minWidth: 0, color: p.ink, fontSize: 15, lineHeight: 21, fontWeight: '600' }, footer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 6 }, discussionMeta: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap: 10 }, tags: { flex: 1, minWidth: 0 }, byline: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '44%', minHeight: 20, flexShrink: 1 }, date: { color: p.muted, fontSize: 10, lineHeight: 15, flexShrink: 0, textAlign: 'right', paddingTop: 3 }, author: { color: p.primaryDark, flexShrink: 1, minWidth: 0, textAlign: 'right', fontSize: 10, lineHeight: 15 },
})
