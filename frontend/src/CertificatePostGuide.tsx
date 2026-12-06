import { useEffect, useRef, useState } from 'react'
import { Copy, Download, ExternalLink, X } from 'lucide-react'

export type CertificatePlatform = 'LinkedIn' | 'Facebook' | 'Instagram' | 'SoloLearn'

const sites: Record<CertificatePlatform, string> = {
  LinkedIn: 'https://www.linkedin.com/feed/', Facebook: 'https://www.facebook.com/',
  Instagram: 'https://www.instagram.com/', SoloLearn: 'https://www.sololearn.com/',
}

export default function CertificatePostGuide({ platform, courseName, file, onDownload, onCopyImage, onCopyCaption, onClose }: {
  platform: CertificatePlatform; courseName: string; file: File;
  onDownload: () => void; onCopyImage: () => void; onCopyCaption: () => void; onClose: () => void;
}) {
  const [preview, setPreview] = useState('')
  const [downloadRequested, setDownloadRequested] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    const url = URL.createObjectURL(file)
    setPreview(url); setDownloadRequested(false)
    return () => URL.revokeObjectURL(url)
  }, [file])
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    heading.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [platform])
  return <section className="certificate-post-guide" role="region" aria-label={`Post certificate on ${platform}`}>
    <header><h3 ref={heading} tabIndex={-1}>Post your certificate on {platform}</h3><button className="icon-button" onClick={onClose} aria-label="Close posting steps"><X size={17}/></button></header>
    <p>Opening {platform} does not attach the certificate automatically. Follow these steps to include the image in your post.</p>
    <div className="certificate-post-preview">{preview && <img src={preview} alt={`${courseName} certificate to attach to your ${platform} post`}/>}<div><b>{courseName}</b><span>Certificate image</span><code>{file.name}</code></div></div>
    <ol>
      <li><b>Save the certificate image</b><p>Download <strong>{file.name}</strong> and find it in your browser’s downloads.</p><div className="certificate-social-actions"><button className="button subtle-button" onClick={() => { onDownload(); setDownloadRequested(true) }}><Download size={14}/>Download image for {platform}</button><button className="button subtle-button" onClick={onCopyImage}><Copy size={14}/>Copy certificate image</button></div>{downloadRequested && <small role="status">Download requested. Check your browser’s downloads before continuing.</small>}</li>
      <li><b>Copy your caption</b><p>You can paste the course name and certificate details into your post.</p><button className="button subtle-button" onClick={onCopyCaption}><Copy size={14}/>Copy post caption</button></li>
      <li><b>Attach the image in {platform}</b>{platform === 'LinkedIn' ? <p>In LinkedIn, choose <strong>Start a post → Photo → Upload from computer</strong>, select <strong>{file.name}</strong>, paste your caption, then review and choose <strong>Post</strong>.</p> : platform === 'SoloLearn' ? <p>Open SoloLearn and use the posting options available to your account. Attach the downloaded image if the editor supports images, or paste a publicly accessible certificate link. A localhost link will not work for other learners.</p> : <p>Create a photo post in {platform}, select <strong>{file.name}</strong>, paste your caption, and finish posting there.</p>}<a className="button primary" href={sites[platform]} target="_blank" rel="noopener noreferrer">Open {platform}<ExternalLink size={14}/></a><p className="feature-body-copy">Keep Cloud Learning open so you can return to copy the image or caption. If image pasting is supported by the post editor, you can paste a copied image; otherwise use the downloaded PNG.</p></li>
    </ol>
  </section>
}
