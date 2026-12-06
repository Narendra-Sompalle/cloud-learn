import { useId } from 'react'
import type { Scene } from './cartoonEngine'

/** Static scenery keeps the animated explorer's render loop inexpensive. */
export default function RoadEnvironment({
  height,
  scene,
}: {
  height: number
  scene: Scene
}) {
  const id = useId().replace(/:/g, '')
  const night = scene.isNight
  const coast = scene.id === 'sunset'
  const blossom = scene.id === 'kyoto'
  const ground = night
    ? ['#1c343b', '#12252d']
    : coast
      ? ['#e7d9ac', '#c4ce9d']
      : ['#e6e9e0', '#d0d9c7']
  const foliage = night
    ? ['#47676a', '#1d4144']
    : blossom
      ? ['#edb8ca', '#b76f91']
      : ['#71836a', '#415940']
  const treeCount = Math.min(64, Math.ceil(height / 260))
  const trees = Array.from({ length: treeCount }, (_, index) => ({
    left: index % 2 === 0 ? 5 + ((index * 7) % 15) : 81 + ((index * 3) % 13),
    top: 55 + index * ((height - 110) / Math.max(1, treeCount)),
    scale: 0.5 + (index % 4) * 0.09,
  }))
  return (
    <div className="cp-road-environment" aria-hidden="true">
      <svg
        className="cp-road-terrain"
        viewBox={`0 0 1000 ${height}`}
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id={`${id}-grass`} x1="0" y1="0" x2="1" y2="1">
            <stop stopColor={ground[0]} />
            <stop offset="1" stopColor={ground[1]} />
          </linearGradient>
          <pattern
            id={`${id}-meadow`}
            width="37"
            height="41"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="m6 13 2-4m-2 4-2-2m22 21 2-5m-2 5-2-2"
              fill="none"
              stroke={night ? '#90b3a3' : '#8b9980'}
              strokeWidth=".8"
              opacity=".08"
            />
            <circle cx="16" cy="29" r="1" fill="#fff" opacity=".25" />
          </pattern>
          <linearGradient id={`${id}-water`} x1="0" y1="0" x2="1" y2="0">
            <stop stopColor={night ? '#213e50' : '#adbec0'} />
            <stop offset="1" stopColor={night ? '#315969' : '#d2dddc'} />
          </linearGradient>
        </defs>
        <path d={`M0 0H1000V${height}H0Z`} fill={`url(#${id}-grass)`} />
        <path
          d={`M0 30Q370 180 120 470T155 ${height}H0Z`}
          fill={night ? '#263e40' : '#c0ceb4'}
          opacity=".5"
        />
        <path
          d={`M1000 0Q740 280 900 560T855 ${height}H1000Z`}
          fill={night ? '#294044' : '#bccbb1'}
          opacity=".6"
        />
        <path
          d={`M980 -30C870 190 1030 390 930 640S1050 ${height - 100} 920 ${height + 20}`}
          fill="none"
          stroke={night ? '#52665b' : '#e3dcc0'}
          strokeWidth="55"
        />
        <path
          d={`M980 -30C870 190 1030 390 930 640S1050 ${height - 100} 920 ${height + 20}`}
          fill="none"
          stroke={`url(#${id}-water)`}
          strokeWidth="40"
        />
        <path d={`M0 0H1000V${height}H0Z`} fill={`url(#${id}-meadow)`} />
      </svg>
      {trees.map((tree, index) => (
        <svg
          key={index}
          className="cp-road-tree"
          viewBox="0 0 64 90"
          style={{
            left: `${tree.left}%`,
            top: tree.top,
            width: 55 * tree.scale,
            height: 78 * tree.scale,
          }}
        >
          <defs>
            <linearGradient
              id={`${id}-leaf-${index}`}
              x1="0"
              y1="0"
              x2="1"
              y2="1"
            >
              <stop stopColor={foliage[0]} />
              <stop offset="1" stopColor={foliage[1]} />
            </linearGradient>
          </defs>
          <ellipse
            cx="33"
            cy="81"
            rx="25"
            ry="7"
            fill="#203f32"
            opacity=".15"
          />
          <path d="M28 81 30 36h6l3 45Z" fill={night ? '#5c5550' : '#8b7255'} />
          {blossom ? (
            <>
              <circle
                cx="32"
                cy="34"
                r="24"
                fill={`url(#${id}-leaf-${index})`}
              />
              <circle cx="20" cy="30" r="14" fill={foliage[0]} />
              <circle cx="41" cy="22" r="15" fill={foliage[0]} />
            </>
          ) : (
            <>
              <path
                d="M32 8 8 51h11L5 69q27 13 54 0L45 51h11Z"
                fill={`url(#${id}-leaf-${index})`}
              />
              <path d="M32 8 18 44h14Z" fill="#fff" opacity=".12" />
              <path
                d="m15 55 17 5 17-5M11 69l21 6 21-6"
                fill="none"
                stroke="#102f27"
                opacity=".16"
                strokeWidth="2"
              />
            </>
          )}
        </svg>
      ))}
    </div>
  )
}
