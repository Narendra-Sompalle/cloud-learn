type CloudLearningMarkProps = { size?: number }

/** Graduation cap and open book: a compact learning mark for Cloud Learning. */
export default function CloudLearningMark({ size = 24 }: CloudLearningMarkProps) {
  return <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true" focusable="false">
    <path d="m5.5 16.7 18.5-8 18.5 8-18.5 8-18.5-8Z" fill="#fff"/>
    <path d="M13 20v7.1c6.9 5.1 15.1 5.1 22 0V20l-11 4.8L13 20Z" fill="#fff" fillOpacity=".94"/>
    <path d="M42.5 17v11" stroke="#fff" strokeWidth="2.8" strokeLinecap="round"/>
    <circle cx="42.5" cy="30.5" r="2.2" fill="#fff"/>
    <path d="M8.5 34.5c5.8-2.4 11-2 15.5 1.3 4.5-3.3 9.7-3.7 15.5-1.3v6c-5.8-2.4-11-2-15.5 1.3-4.5-3.3-9.7-3.7-15.5-1.3v-6Z" fill="#fff"/>
    <path d="M24 35.8v6" stroke="#2e9be2" strokeWidth="1.8" strokeLinecap="round"/>
  </svg>
}
