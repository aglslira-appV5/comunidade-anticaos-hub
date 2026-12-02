'use client'
import { useOrg } from '@components/Contexts/OrgContext'
import AuthenticatedClientElement from '@components/Security/AuthenticatedClientElement'
import ConfirmationModal from '@components/Objects/StyledElements/ConfirmationModal/ConfirmationModal'
import Modal from '@components/Objects/StyledElements/Modal/Modal'
import ManageAccessPopover from '@components/Dashboard/Library/ManageAccessPopover'
import { getUriWithOrg } from '@services/config/config'
import { deleteCourseFromBackend, cloneCourse } from '@services/courses/courses'
import { exportCourse, downloadBlob, ExportStatus } from '@services/courses/transfer'
import { exportToast } from '@components/Objects/StyledElements/Toast/ExportToast'
import { getCourseThumbnailMediaDirectory, getUserAvatarMediaDirectory } from '@services/media/media'
import { useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '@/lib/query/keys'
import { getCourseMetadata } from '@services/courses/courses'
import { BookMinus, FilePenLine, Settings2, MoreVertical, Copy, Download, CheckSquare, Square, Lock } from 'lucide-react'
import { useLHSession } from '@components/Contexts/LHSessionContext'
import Link from 'next/link'
import React from 'react'
import toast from 'react-hot-toast'
import UserAvatar from '@components/Objects/UserAvatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@components/ui/dropdown-menu"
import { useTranslation } from 'react-i18next'
import { noIdioma } from '@/lib/conteudoNoIdioma'
import { formatDate } from '@/lib/format'
import { useLHAnalytics, AnalyticsEvent } from '@services/analytics'
import { useMeusAcessos } from '@/hooks/useMeusAcessos'
import { COMPLEMENTOS_P10, kitFromTags, rotuloDoCard, destinoDoKit, podeDecidir, textoEmBreve } from '@/lib/anticaos/kits'
import useAdminStatus from '@components/Hooks/useAdminStatus'

type Course = {
  course_uuid: string
  name: string
  description: string
  thumbnail_image: string
  org_id: string | number
  update_date: string
  public?: boolean
  published?: boolean
  tags?: string
  authors?: Array<{
    user: {
      id: string
      user_uuid: string
      avatar_image: string
      first_name: string
      last_name: string
      username: string
    }
    authorship: 'CREATOR' | 'CONTRIBUTOR' | 'MAINTAINER' | 'REPORTER'
    authorship_status: 'ACTIVE' | 'INACTIVE' | 'PENDING'
  }>
}

type PropsType = {
  course: Course
  orgslug: string
  customLink?: string
  isDashboard?: boolean
  isSelected?: boolean
  onToggleSelect?: (_courseUuid: string) => void
  isPriority?: boolean
}

export const removeCoursePrefix = (course_uuid: string) => course_uuid.replace('course_', '')

function CourseThumbnail({ course, orgslug, customLink, isDashboard = false, isSelected = false, onToggleSelect, isPriority = false }: PropsType) {
  const { t, i18n } = useTranslation()
  const org = useOrg() as any
  const session = useLHSession() as any
  const queryClient = useQueryClient()
  const { track } = useLHAnalytics('learner')
  const { acessosByKit, isLoading: acessosLoading } = useMeusAcessos()
  const { isAdmin, loading: adminLoading } = useAdminStatus()
  const sessaoCarregando = session?.status === 'loading'
  const isLogado = Boolean(session?.data?.tokens?.access_token)

  const prontoParaDecidir = podeDecidir({
    sessaoCarregando,
    adminCarregando: adminLoading,
    logado: isLogado,
    acessosCarregando: acessosLoading,
  })

  const kitCode = kitFromTags(course.tags)
  const kitEntitlement = (kitCode && prontoParaDecidir)
    ? (acessosByKit[kitCode] ?? ((COMPLEMENTOS_P10.has(kitCode) || kitCode === 'relatorio-sexta') && !isLogado ? { kit: kitCode, status: 'sem_acesso' } : null))
    : null
  const kitAcessoRotulo = (kitEntitlement && prontoParaDecidir)
    ? rotuloDoCard(kitEntitlement, i18n.language, acessosByKit)
    : null

  const destino = (kitCode && prontoParaDecidir)
    ? destinoDoKit({
        kit: kitCode,
        status: kitEntitlement?.status,
        logado: isLogado,
        equipe: isAdmin,
        acessos: acessosByKit,
      })
    : 'curso'

  const isVendas = typeof destino === 'object' && Boolean(destino.vendas)
  const isEmBreve = destino === 'em_breve'
  const courseLink = isVendas
    ? (destino as { vendas: string }).vendas
    : customLink
    ? customLink
    : getUriWithOrg(orgslug, `/course/${removeCoursePrefix(course.course_uuid)}`)

  const cleanUuid = removeCoursePrefix(course.course_uuid)

  const handleCardOpen = () => {
    track(AnalyticsEvent.CourseCardOpened, {
      course_uuid: cleanUuid,
      source: isDashboard ? 'dashboard' : 'catalog',
    })
  }

  // Prefetch course meta on hover so the course page feels instant
  const handleMouseEnter = () => {
    if (!isVendas && !isEmBreve) {
      queryClient.prefetchQuery({
        queryKey: queryKeys.courses.meta(cleanUuid),
        queryFn: () => getCourseMetadata(cleanUuid, {}, session?.data?.tokens?.access_token, { slim: true }),
        staleTime: 60_000,
      })
    }
  }

  const handleSelectClick = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    onToggleSelect?.(course.course_uuid)
  }

  const activeAuthors = course.authors?.filter(author => author.authorship_status === 'ACTIVE') || []
  const displayedAuthors = activeAuthors.slice(0, 3)
  const hasMoreAuthors = activeAuthors.length > 3
  const remainingAuthorsCount = activeAuthors.length - 3

  const deleteCourse = async () => {
    const toastId = toast.loading(t('courses.deleting_course'))
    try {
      await deleteCourseFromBackend(course.course_uuid, session.data?.tokens?.access_token)
      queryClient.invalidateQueries({ queryKey: ['courses'] })
      toast.success(t('courses.course_deleted_success'))
    } catch (_error) {
      toast.error(t('courses.course_deleted_error'))
    } finally {
      toast.dismiss(toastId)
    }
  }

  const handleCloneCourse = async () => {
    const toastId = toast.loading(t('courses.cloning_course'))
    try {
      const result = await cloneCourse(course.course_uuid, session.data?.tokens?.access_token)
      if (result.success) {
        queryClient.invalidateQueries({ queryKey: ['courses'] })
        toast.success(t('courses.course_cloned_success'))
      } else {
        toast.error(result.HTTPmessage || t('courses.course_cloned_error'))
      }
    } catch (_error) {
      toast.error(t('courses.course_cloned_error'))
    } finally {
      toast.dismiss(toastId)
    }
  }

  const handleExportCourse = async () => {
    const toastId = exportToast.start('single', course.name)

    try {
      const blob = await exportCourse(
        course.course_uuid,
        session.data?.tokens?.access_token,
        (progress, status) => {
          exportToast.update(toastId, status as ExportStatus, progress, course.name, undefined, 'single')
        }
      )
      const timestamp = new Date().toISOString().split('T')[0]
      downloadBlob(blob, `${course.name.replace(/[^a-z0-9]/gi, '_')}-${timestamp}.zip`)
      exportToast.complete(toastId, course.name, undefined, 'single')
    } catch (error: any) {
      exportToast.error(toastId, error.message || t('courses.course_exported_error'), course.name, undefined, 'single')
    }
  }

  const thumbnailImage = course.thumbnail_image
    ? getCourseThumbnailMediaDirectory(org?.org_uuid, course.course_uuid, course.thumbnail_image)
    : '/empty_thumbnail.png'

  const coverInner = (
    <>
      {/* Hidden img gives the browser a real resource hint so it can fetch the background-image early as an LCP candidate */}
      {isPriority && (
        <img
          src={thumbnailImage}
          alt=""
          aria-hidden="true"
          fetchPriority="high"
          className="absolute w-0 h-0 opacity-0 pointer-events-none"
        />
      )}
      <div
        className={`w-full h-full bg-cover bg-center transition-transform duration-500 ${isEmBreve ? '' : 'group-hover:scale-105'}`}
        style={{ backgroundImage: `url(${thumbnailImage})` }}
      />
      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/5 transition-colors duration-300" />
      {destino === 'em_breve' && (
        <div
          style={{ position: 'absolute', top: 0, right: 0, zIndex: 10, width: '124px', height: '124px', overflow: 'hidden', pointerEvents: 'none' }}
        >
          <span
            data-em-breve
            style={{ position: 'absolute', display: 'block', width: '188px', textAlign: 'center', transform: 'rotate(45deg)', right: '-48px', top: '27px', padding: '7px 0', fontSize: '11px', fontWeight: 800, letterSpacing: '.12em', textTransform: 'uppercase', lineHeight: 1.3, color: '#2a2205', background: 'linear-gradient(170deg, #f0d978 0%, #D4AF37 42%, #9a7d22 100%)', boxShadow: '0 1px 0 rgba(255,255,255,.55) inset, 0 -1px 0 rgba(0,0,0,.28) inset, 0 6px 12px rgba(0,0,0,.35)' }}
          >
            {textoEmBreve(i18n.language)}
          </span>
        </div>
      )}
      {isDashboard && (
        <div className="absolute bottom-2 start-2">
          {course.published ? (
            <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide bg-green-100 text-green-700 rounded-full">
              {t('courses.published')}
            </span>
          ) : (
            <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide bg-yellow-100 text-yellow-700 rounded-full">
              {t('courses.unpublished')}
            </span>
          )}
        </div>
      )}
    </>
  )

  return (
    <div onMouseEnter={handleMouseEnter} className={`group relative flex flex-col bg-white rounded-xl nice-shadow overflow-hidden w-full transition-all duration-300 hover:scale-[1.01] ${isSelected ? 'ring-2 ring-black ring-offset-2' : ''} ${kitAcessoRotulo?.tom === 'apagado' ? 'opacity-75 grayscale' : ''}`}>
      {/* Selection checkbox - visible on hover or when selected (dashboard only) */}
      {isDashboard && onToggleSelect && (
        <button
          onClick={handleSelectClick}
          aria-label={isSelected ? 'Deselect course' : 'Select course'}
          className={`absolute top-2 start-2 z-20 p-1.5 bg-white/90 backdrop-blur-sm rounded-full hover:bg-white transition-all shadow-md ${
            isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          {isSelected ? (
            <CheckSquare className="w-4 h-4 text-black" />
          ) : (
            <Square className="w-4 h-4 text-gray-500" />
          )}
        </button>
      )}

      {/* Options menu - visible on hover or when dropdown is open */}
      <AdminEditOptions
        course={course}
        orgSlug={orgslug}
        deleteCourse={deleteCourse}
        cloneCourse={handleCloneCourse}
        exportCourse={handleExportCourse}
        isDashboard={isDashboard}
      />

      {destino === 'em_breve' ? (
        <div
          aria-disabled="true"
          className="block relative aspect-video overflow-hidden bg-gray-50 cursor-not-allowed"
        >
          {coverInner}
        </div>
      ) : (
        <Link
          prefetch={false}
          href={courseLink}
          target={isVendas ? '_blank' : undefined}
          rel={isVendas ? 'noopener noreferrer' : undefined}
          onClick={handleCardOpen}
          className="block relative aspect-video overflow-hidden bg-gray-50"
        >
          {coverInner}
        </Link>
      )}

      <div className="p-3 flex flex-col space-y-1.5">
        <div className="flex items-start justify-between">
          {destino === 'em_breve' ? (
            <span
              aria-disabled="true"
              className="text-base font-bold text-gray-900 leading-tight line-clamp-1 cursor-not-allowed"
              dir="auto"
            >
              {noIdioma(course.name, i18n.language)}
            </span>
          ) : (
            <Link
              prefetch={false}
              href={courseLink}
              target={isVendas ? '_blank' : undefined}
              rel={isVendas ? 'noopener noreferrer' : undefined}
              onClick={handleCardOpen}
              className="text-base font-bold text-gray-900 leading-tight hover:text-black transition-colors line-clamp-1"
              dir="auto"
            >
              {noIdioma(course.name, i18n.language)}
            </Link>
          )}
        </div>
        
        {course.description && (
          <p className="text-[11px] text-gray-500 line-clamp-2 min-h-[1.5rem]">
            {noIdioma(course.description, i18n.language)}
          </p>
        )}

        <div className="pt-1.5 flex items-center justify-between border-t border-gray-100">
          <div className="flex items-center gap-2">
            {displayedAuthors.length > 0 && (
              <div className="flex -space-x-2 items-center">
                {displayedAuthors.map((author, index) => (
                  <div 
                    key={author.user.user_uuid} 
                    className="relative"
                    style={{ zIndex: displayedAuthors.length - index }}
                  >
                    <UserAvatar
                      border="border-2"
                      rounded="rounded-full"
                      avatar_url={author.user.avatar_image ? getUserAvatarMediaDirectory(author.user.user_uuid, author.user.avatar_image) : ''}
                      predefined_avatar={author.user.avatar_image ? undefined : 'empty'}
                      width={20}
                      showProfilePopup={true}
                      userId={author.user.id}
                    />
                  </div>
                ))}
                {hasMoreAuthors && (
                  <div className="relative z-0">
                    <div className="flex items-center justify-center w-[20px] h-[20px] text-[8px] font-bold text-gray-600 bg-gray-100 border-2 border-white rounded-full">
                      +{remainingAuthorsCount}
                    </div>
                  </div>
                )}
              </div>
            )}
            
            {course.update_date && (
              <span className="text-[9px] font-bold text-gray-400 uppercase tracking-widest">
                {formatDate(course.update_date, i18n.language, { dateStyle: undefined, month: 'short', day: 'numeric' })}
              </span>
            )}
          </div>
          
          {destino === 'em_breve' ? (
            <span
              aria-disabled="true"
              className="text-[10px] font-bold text-gray-400 uppercase tracking-wider cursor-not-allowed"
            >
              {t('courses.start_learning')}
            </span>
          ) : (
            <Link
              prefetch={false}
              href={courseLink}
              target={isVendas ? '_blank' : undefined}
              rel={isVendas ? 'noopener noreferrer' : undefined}
              onClick={handleCardOpen}
              className="text-[10px] font-bold text-gray-400 hover:text-gray-900 transition-colors uppercase tracking-wider"
            >
              {t('courses.start_learning')}
            </Link>
          )}
        </div>
      </div>

      {kitAcessoRotulo && (
        <div
          className={`px-3 py-1.5 border-t text-xs flex items-center justify-between gap-2 ${
            kitAcessoRotulo.tom === 'dourado'
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-700'
              : kitAcessoRotulo.tom === 'apagado'
              ? 'bg-gray-100/90 border-gray-200 text-gray-500'
              : kitAcessoRotulo.tom === 'cadeado' || kitAcessoRotulo.tom === 'em_breve'
              ? 'bg-gray-50 border-gray-200 text-gray-700'
              : 'bg-gray-50 border-gray-100 text-gray-600'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {(kitAcessoRotulo.tom === 'cadeado' || kitAcessoRotulo.tom === 'em_breve') && (
              <Lock className="w-3.5 h-3.5 shrink-0 text-gray-600" />
            )}
            <span className="truncate font-semibold text-[11px] leading-tight">
              {kitAcessoRotulo.texto}
            </span>
          </div>

          {kitAcessoRotulo.botao && (
            <a
              href={kitAcessoRotulo.botao.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                e.stopPropagation()
              }}
              className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded transition-colors whitespace-nowrap bg-amber-500 hover:bg-amber-600 text-white shadow-xs"
            >
              {kitAcessoRotulo.botao.texto}
            </a>
          )}
        </div>
      )}
    </div>
  )
}

const AdminEditOptions = ({ course, orgSlug, deleteCourse, cloneCourse, exportCourse, isDashboard = false }: {
  course: Course
  orgSlug: string
  deleteCourse: () => Promise<void>
  cloneCourse: () => Promise<void>
  exportCourse: () => Promise<void>
  isDashboard?: boolean
}) => {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = React.useState(false)
  const [accessOpen, setAccessOpen] = React.useState(false)

  return (
    <AuthenticatedClientElement
      action="update"
      ressourceType="courses"
      checkMethod="roles"
      orgId={course.org_id}
    >
      <div className={`absolute top-2 end-2 z-20 transition-opacity ${
        isDashboard && !isOpen ? 'opacity-0 group-hover:opacity-100' : 'opacity-100'
      }`}>
        <DropdownMenu open={isOpen} onOpenChange={setIsOpen}>
          <DropdownMenuTrigger asChild>
            <button aria-label="Course actions"className="p-1.5 bg-white/90 backdrop-blur-sm rounded-full hover:bg-white transition-all shadow-md">
              <MoreVertical size={18} className="text-gray-700" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem asChild>
              <Link prefetch={false} href={getUriWithOrg(orgSlug, `/dash/courses/course/${removeCoursePrefix(course.course_uuid)}/content`)} className="flex items-center cursor-pointer">
                <FilePenLine className="me-2 h-4 w-4" /> {t('courses.edit_content')}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link prefetch={false} href={getUriWithOrg(orgSlug, `/dash/courses/course/${removeCoursePrefix(course.course_uuid)}/general`)} className="flex items-center cursor-pointer">
                <Settings2 className="me-2 h-4 w-4" /> {t('common.settings')}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <ConfirmationModal
                confirmationButtonText={t('courses.clone_course')}
                confirmationMessage={t('courses.clone_course_confirm')}
                dialogTitle={t('courses.clone_course_title', { name: course.name })}
                dialogTrigger={
                  <button className="w-full text-start flex items-center px-2 py-1.5 text-sm text-gray-700 hover:bg-gray-50 rounded-md transition-colors">
                    <Copy className="me-2 h-4 w-4" /> {t('courses.clone_course')}
                  </button>
                }
                functionToExecute={cloneCourse}
                status="info"
              />
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <button
                onClick={exportCourse}
                className="w-full text-start flex items-center px-2 py-1.5 text-sm text-gray-700 hover:bg-gray-50 rounded-md transition-colors"
              >
                <Download className="me-2 h-4 w-4" /> {t('courses.export_course')}
              </button>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <button
                onClick={() => setAccessOpen(true)}
                className="w-full text-start flex items-center px-2 py-1.5 text-sm text-gray-700 hover:bg-gray-50 rounded-md transition-colors"
              >
                <Lock className="me-2 h-4 w-4" /> {t('library.manage_access')}
              </button>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <ConfirmationModal
                confirmationButtonText={t('courses.delete_course')}
                confirmationMessage={t('courses.delete_course_confirm')}
                dialogTitle={t('courses.delete_course_title', { name: course.name })}
                dialogTrigger={
                  <button className="w-full text-start flex items-center px-2 py-1.5 text-sm text-red-600 hover:bg-red-50 rounded-md transition-colors">
                    <BookMinus className="me-2 h-4 w-4" /> {t('courses.delete_course')}
                  </button>
                }
                functionToExecute={deleteCourse}
                status="warning"
              />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Modal
          isDialogOpen={accessOpen}
          onOpenChange={setAccessOpen}
          minHeight="no-min"
          minWidth="md"
          dialogTitle={t('library.manage_access')}
          dialogContent={
            <ManageAccessPopover
              resource_uuid={course.course_uuid}
              resourceType="courses"
              orgslug={orgSlug}
            />
          }
        />
      </div>
    </AuthenticatedClientElement>
  )
}

export default CourseThumbnail
