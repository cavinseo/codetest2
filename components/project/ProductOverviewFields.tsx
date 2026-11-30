'use client';
// 개요의 제품명·이미지·시장·고객 정보를 편집 권한에 맞게 표시한다.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { optimizeReportImage } from '@/lib/final-report-image';
import { getProductOverviewImages, relatedImagesPatch, PRODUCT_IMAGE_MAX_LENGTH, RELATED_IMAGE_MAX_COUNT, type ProductOverview } from '@/lib/product-overview';
import ProductOverviewContent from './ProductOverviewContent';

interface Props {
    value: ProductOverview;
    editing?: boolean;
    disabled?: boolean;
    onChange?: (patch: ProductOverview) => void;
    onBusy?: (busy: boolean) => void;
    onError?: (error: string) => void;
}

export default function ProductOverviewFields({ value, editing = false, disabled = false, onChange, onBusy, onError }: Props) {
    const generation = useRef(0);
    const reading = useRef(false);
    const [isReading, setIsReading] = useState(false);
    const [marketPreview, setMarketPreview] = useState(false);
    // 크게 보고 있는 관련이미지. 칸 안의 작은 미리보기로는 공정도·BM 도식의 글씨를 읽을 수 없다.
    const [zoomedIndex, setZoomedIndex] = useState<number | null>(null);
    const images = getProductOverviewImages(value);
    const zoomedImage = zoomedIndex === null ? undefined : images[zoomedIndex];
    useEffect(() => () => { generation.current += 1; onBusy?.(false); }, [onBusy]);
    useEffect(() => { if (!editing) setMarketPreview(false); }, [editing]);
    useEffect(() => {
        if (!zoomedImage) return;
        const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setZoomedIndex(null); };
        window.addEventListener('keydown', closeOnEscape);
        return () => window.removeEventListener('keydown', closeOnEscape);
    }, [zoomedImage]);
    async function selectImages(files: File[]) {
        if (!files.length || reading.current) return;
        if (images.length + files.length > RELATED_IMAGE_MAX_COUNT) {
            onError?.(`관련이미지는 최대 ${RELATED_IMAGE_MAX_COUNT}개까지 올릴 수 있습니다.`);
            return;
        }
        const selection = ++generation.current;
        reading.current = true;
        setIsReading(true);
        onBusy?.(true);
        onError?.('');
        try {
            if (files.some(file => !['image/png', 'image/jpeg'].includes(file.type))) throw new Error('PNG 또는 JPEG 이미지를 선택하세요.');
            const addedImages = [];
            for (const file of files) {
                const image = await optimizeReportImage(file);
                if (image.dataUrl.length > PRODUCT_IMAGE_MAX_LENGTH) throw new Error('이미지가 큽니다. 더 작은 이미지로 다시 선택하세요.');
                addedImages.push(image);
            }
            if (selection === generation.current) onChange?.(relatedImagesPatch([...images, ...addedImages]));
        } catch (error) {
            if (selection === generation.current) onError?.(error instanceof Error ? error.message : '이미지를 읽지 못했습니다.');
        } finally {
            if (selection === generation.current) {
                reading.current = false;
                setIsReading(false);
                onBusy?.(false);
            }
        }
    }
    return <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {([
            ['productName', '제품(서비스) 명'], ['marketDefinition', '시장정의'], ['targetCustomer', '목표 고객'],
        ] as const).map(([key, label]) => <div key={key} className={`rounded-lg border border-white/[0.08] bg-white/[0.03] p-4${key === 'productName' ? ' lg:col-span-2' : ''}`}>
            {key === 'marketDefinition' ? <>
                {editing ? <>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <p id="market-definition-help" className="text-xs text-gray-500">Markdown(MD)·HTML로 입력할 수 있습니다.</p>
                        <button type="button" disabled={disabled} className="btn-secondary text-xs" aria-label={`시장정의 ${marketPreview ? '편집으로 돌아가기' : '미리보기'}`} aria-expanded={marketPreview} onClick={() => setMarketPreview(!marketPreview)}>
                            {marketPreview ? '편집으로 돌아가기' : '미리보기'}
                        </button>
                    </div>
                    {marketPreview ? <>
                        <p className="mb-2 text-sm text-gray-300">{label}</p>
                        <div role="region" aria-label="시장정의 미리보기" className="min-h-24 rounded-md border border-white/[0.08] p-3">
                            <ProductOverviewContent value={value[key]} emptyMessage="미리볼 내용이 없습니다." />
                        </div>
                    </> : <label className="block text-sm text-gray-300">{label}
                        <textarea rows={5} maxLength={20_000} aria-label={label} aria-describedby="market-definition-help" className="input mt-2 w-full" value={value[key] ?? ''} disabled={disabled} onChange={event => onChange?.({ [key]: event.target.value })} />
                    </label>}
                </> : <><p className="text-xs text-gray-500 mb-2">{label}</p><ProductOverviewContent value={value[key]} /></>}
            </> : editing ? <label className="block text-sm text-gray-300">{label}
                <textarea rows={key === 'productName' ? 1 : 3} maxLength={key === 'productName' ? 300 : 20_000} className="input mt-2 w-full" value={value[key] ?? ''} disabled={disabled} onChange={event => onChange?.({ [key]: event.target.value })} />
            </label> : <><p className="text-xs text-gray-500 mb-2">{label}</p><p className="text-sm text-white whitespace-pre-wrap">{value[key] || '입력된 내용이 없습니다.'}</p></>}
        </div>)}
        <div className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-4 space-y-3 lg:col-span-2">
            <p className="text-xs text-gray-500">관련이미지 올리기</p>
            <p className="text-sm text-gray-400">제품 이미지와 BM(비즈니스 모델) 이미지를 최대 3개까지 올려 주세요.</p>
            <p className="text-xs text-gray-500">{images.length} / {RELATED_IMAGE_MAX_COUNT}개</p>
            {images.length ? <div className="grid gap-3 sm:grid-cols-3">
                {images.map((image, index) => <div key={index} className="space-y-2">
                    <button type="button" className="block w-full cursor-zoom-in" title="클릭하면 크게 봅니다" onClick={() => setZoomedIndex(index)}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- 개요에 저장한 최적화 이미지를 직접 표시한다. */}
                        <img src={image.dataUrl} alt={`관련이미지 ${index + 1}`} className="h-40 w-full rounded object-contain" />
                    </button>
                    {editing && <button type="button" disabled={disabled || isReading} className="btn-secondary text-xs" onClick={() => onChange?.(relatedImagesPatch(images.filter((_, imageIndex) => imageIndex !== index)))}>관련이미지 {index + 1} 삭제</button>}
                </div>)}
            </div> : <p className="text-sm text-gray-500">등록된 이미지가 없습니다.</p>}
            {editing && <label className="block text-sm text-gray-300">이미지 선택
                <input type="file" accept="image/png,image/jpeg" multiple disabled={disabled || isReading || images.length >= RELATED_IMAGE_MAX_COUNT} className="block mt-2 max-w-full" onChange={event => { void selectImages(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
                <span className="mt-2 block text-xs text-gray-500">PNG/JPEG · 원본 20MB 이하 · 저장 전 자동 최적화합니다.</span>
            </label>}
        </div>
        {/* 화면 전체를 덮는 확대 창. 어디를 눌러도(이미지 포함) 닫힌다. 개요 카드의 애니메이션
            transform 이 fixed 위치의 기준을 카드로 바꿀 수 있어 body 에 붙인다. */}
        {zoomedImage && createPortal(
            <div role="dialog" aria-modal="true" aria-label={`관련이미지 ${zoomedIndex! + 1} 확대`} className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-black/80 p-4" onClick={() => setZoomedIndex(null)}>
                {/* eslint-disable-next-line @next/next/no-img-element -- 개요에 저장한 최적화 이미지를 직접 표시한다. */}
                <img src={zoomedImage.dataUrl} alt={`관련이미지 ${zoomedIndex! + 1} 확대`} className="max-h-full max-w-full rounded object-contain" />
            </div>,
            document.body,
        )}
    </div>;
}
