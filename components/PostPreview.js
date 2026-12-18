import Link from 'next/link'
import {useRouter} from 'next/router'
import {AiFillTag} from 'react-icons/ai'

// Fallback cover for blog posts that don't have their own image (or whose image
// fails to load), so image-optional posts render a friendly baby goat instead of
// a broken-image placeholder. Also used by the full post page (pages/blog/[slug].js).
export const PLACEHOLDER_COVER = '/uploads/baby_goat.webp'

// Formats individual blog post previews in /blog
const PostPreview = (props) => {
	const currentRoute = useRouter().asPath

	if (
		currentRoute === '/blog' ||
		currentRoute === '/blog/category/album-review' ||
		currentRoute === '/blog/category/show-review' ||
		currentRoute === '/blog/category/artist-interview'
	) {
		return (
			<Link href={`/blog/${props.slug}`} legacyBehavior={false}>
				<div
					key={props.id}
					className="mb-5 flex w-72 cursor-pointer flex-col gap-2 lg:w-[23.5rem] "
				>
					<img
						src={props.cover || PLACEHOLDER_COVER}
						onError={(e) => {
							e.currentTarget.onerror = null
							e.currentTarget.src = PLACEHOLDER_COVER
						}}
						className="h-72 w-72 object-cover lg:h-[23.5rem] lg:w-[23.5rem]"
						alt={props.title}
					/>
					<span className="text-left text-xl font-bold">{props.title}</span>
					<p>{props.subtitle}</p>
				</div>
			</Link>
		)
	} else {
		// Formats individual blog post previews on the homepage

		let displayCategories 
		if (props.categories) {
			displayCategories = props.categories.filter(category => category.category._sys.filename !== 'specialty-show');
		}
	
	
		return (
			<Link href={`/blog/${props.slug}`} legacyBehavior={false}>
				<div
					key={props.id}
					className="mb-5  flex w-72 cursor-pointer flex-col gap-2 md:w-[22rem]"
				>
					<img
						src={props.cover || PLACEHOLDER_COVER}
						onError={(e) => {
							e.currentTarget.onerror = null
							e.currentTarget.src = PLACEHOLDER_COVER
						}}
						className="h-72 w-72 object-cover md:h-[22rem] md:w-[22rem]"
						alt={props.title}
					/>
					<span className="text-left text-xl font-bold">{props.title}</span>
					<p>{props.subtitle}</p>
					{displayCategories && displayCategories.map((category) => (

						<div key={category.category._sys.filename} className="my-2 flex cursor-pointer justify-start whitespace-nowrap">
							
							<div className="flex rounded-full border border-slate-400 pl-1 pr-3 py-1 text-sm text-slate-100"><AiFillTag size={18} className="mr-3 mt-0.5" />{category.category.title}</div>
						</div>
					))}
				</div>
			</Link>
		)
	}
}

export default PostPreview
