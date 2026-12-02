USE [ACube_PRL_PROD]
GO
/****** Object:  User [PRL]    Script Date: 8/17/2026 7:56:00 AM ******/
CREATE USER [PRL] WITHOUT LOGIN WITH DEFAULT_SCHEMA=[dbo]
GO
/****** Object:  User [ResHealthCare]    Script Date: 8/17/2026 7:56:00 AM ******/
CREATE USER [ResHealthCare] WITHOUT LOGIN WITH DEFAULT_SCHEMA=[ResHealthCare]
GO
ALTER ROLE [db_owner] ADD MEMBER [PRL]
GO
ALTER ROLE [db_owner] ADD MEMBER [ResHealthCare]
GO
/****** Object:  Schema [LOGIN]    Script Date: 8/17/2026 7:56:00 AM ******/
CREATE SCHEMA [LOGIN]
GO
/****** Object:  Schema [PAY]    Script Date: 8/17/2026 7:56:00 AM ******/
CREATE SCHEMA [PAY]
GO
/****** Object:  Schema [ResHealthCare]    Script Date: 8/17/2026 7:56:00 AM ******/
CREATE SCHEMA [ResHealthCare]
GO
/****** Object:  Schema [SUPPORT]    Script Date: 8/17/2026 7:56:00 AM ******/
CREATE SCHEMA [SUPPORT]
GO
/****** Object:  Table [dbo].[ActivityLog]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[ActivityLog](
	[ActivityLogId] [int] IDENTITY(1,1) NOT NULL,
	[Activity] [nvarchar](50) NULL,
	[IP] [nvarchar](50) NULL,
	[Datetime] [nvarchar](50) NULL,
	[EmpId] [nvarchar](50) NULL,
	[Role] [nvarchar](50) NULL,
 CONSTRAINT [PK_ActivityLog] PRIMARY KEY CLUSTERED 
(
	[ActivityLogId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[AssetsForEmployee]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[AssetsForEmployee](
	[AssetId] [int] IDENTITY(1,1) NOT NULL,
	[AssetType] [varchar](50) NULL,
	[AssetCode] [varchar](50) NULL,
	[AssertDetails] [varchar](max) NULL,
	[AssetValue] [varchar](50) NULL,
	[AssetStatus] [varchar](50) NULL,
	[IssueDate] [varchar](50) NULL,
	[ValidTill] [varchar](50) NULL,
	[ReturnedOn] [varchar](50) NULL,
	[Remarks] [varchar](max) NULL,
	[EmpId] [int] NOT NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_AssetsForEmployee] PRIMARY KEY CLUSTERED 
(
	[AssetId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [dbo].[Banks]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[Banks](
	[BankId] [int] IDENTITY(1,1) NOT NULL,
	[BankName] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[CompanyId] [int] NULL,
	[IsActive] [bit] NULL,
 CONSTRAINT [PK_Banks] PRIMARY KEY CLUSTERED 
(
	[BankId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[Company]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[Company](
	[CompanyId] [int] IDENTITY(3578,9) NOT NULL,
	[CompanyName] [varchar](50) NOT NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[IsActive] [bit] NULL,
 CONSTRAINT [PK_Company] PRIMARY KEY CLUSTERED 
(
	[CompanyId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[CompanyPolicy]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[CompanyPolicy](
	[ID] [int] IDENTITY(1,1) NOT NULL,
	[Contentinfo] [varchar](max) NOT NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[CompanyId] [int] NULL,
 CONSTRAINT [PK_Policy] PRIMARY KEY CLUSTERED 
(
	[ID] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [dbo].[CompanySeal]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[CompanySeal](
	[ID] [int] IDENTITY(1,1) NOT NULL,
	[ImageName] [varchar](50) NULL,
	[CreatedUserName] [nvarchar](50) NULL,
	[ModifiedUserName] [nvarchar](50) NULL,
	[CreatedDateTime] [nvarchar](50) NULL,
	[ModifiedDateTime] [nvarchar](50) NULL,
	[CompanyId] [int] NULL,
 CONSTRAINT [PK_CompanySeal] PRIMARY KEY CLUSTERED 
(
	[ID] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[CompanySettings]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[CompanySettings](
	[CompSettingId] [int] IDENTITY(1,1) NOT NULL,
	[CompName] [varchar](50) NULL,
	[Logopath] [varchar](max) NULL,
	[Address] [varchar](max) NULL,
	[PhoneNumber] [varchar](50) NULL,
	[FaxNumber] [varchar](50) NULL,
	[EmpId] [int] NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ImageName] [varchar](50) NULL,
	[CompanyId] [int] NULL,
	[EmpIdPrefix] [varchar](50) NULL,
	[Email] [varchar](50) NULL,
	[Website] [varchar](50) NULL,
	[Address1] [varchar](50) NULL,
	[City] [varchar](50) NULL,
	[Pincode] [varchar](50) NULL,
	[IsTax] [bit] NULL,
	[EmpLeaves] [decimal](18, 2) NULL,
	[WeekDays] [int] NULL,
	[SubscEmpCount] [int] NULL,
 CONSTRAINT [PK_CompanySettings] PRIMARY KEY CLUSTERED 
(
	[CompSettingId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [dbo].[Countries]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[Countries](
	[CountryId] [int] IDENTITY(1,1) NOT NULL,
	[Country] [varchar](max) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[CompanyId] [int] NULL,
	[IsActive] [bit] NULL,
 CONSTRAINT [PK_Countries] PRIMARY KEY CLUSTERED 
(
	[CountryId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [dbo].[DepartmentEmails]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[DepartmentEmails](
	[ID] [int] IDENTITY(1,1) NOT NULL,
	[DepartmentId] [int] NOT NULL,
	[Email] [nvarchar](max) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CompanyId] [int] NULL,
 CONSTRAINT [PK_DepartmentEmails] PRIMARY KEY CLUSTERED 
(
	[ID] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [dbo].[Departments]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[Departments](
	[DepartmentId] [int] IDENTITY(1,1) NOT NULL,
	[Department] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[CompanyId] [int] NULL,
	[IsActive] [bit] NULL,
 CONSTRAINT [PK_usp_Departments] PRIMARY KEY CLUSTERED 
(
	[DepartmentId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[dummy]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[dummy](
	[D1] [varchar](50) NULL
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpBankAccounts]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpBankAccounts](
	[EmpBankTableId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[Flag] [bit] NOT NULL,
	[BankName] [varchar](max) NULL,
	[Branch] [varchar](max) NULL,
	[NameInBank] [varchar](50) NULL,
	[AccountNo] [varchar](max) NULL,
	[IFSCCode] [varchar](50) NULL,
	[AccountType] [varchar](50) NULL,
	[PaymentModeId] [int] NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpBankAccounts] PRIMARY KEY CLUSTERED 
(
	[EmpBankTableId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpDesignation]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpDesignation](
	[DesignationId] [int] IDENTITY(1,1) NOT NULL,
	[Designation] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CompanyId] [int] NULL,
	[IsActive] [bit] NULL,
 CONSTRAINT [PK_usp_EmpDesignation] PRIMARY KEY CLUSTERED 
(
	[DesignationId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpDocuments]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpDocuments](
	[DocumentId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[DocName] [varchar](max) NULL,
	[Category] [varchar](50) NULL,
	[Description] [varchar](max) NULL,
	[FileName] [varchar](max) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpDocuments] PRIMARY KEY CLUSTERED 
(
	[DocumentId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpEducationalDetials]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpEducationalDetials](
	[EducationId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[Qualification] [varchar](50) NULL,
	[From] [varchar](50) NULL,
	[To] [varchar](50) NULL,
	[Institute] [varchar](max) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpEducationalDetials] PRIMARY KEY CLUSTERED 
(
	[EducationId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpExitDetails]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpExitDetails](
	[EmpExitId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[ExitInterviewDate] [varchar](50) NULL,
	[Notes] [varchar](max) NULL,
	[LeavingDate] [varchar](50) NULL,
	[SettledOn] [varchar](50) NULL,
	[IsEmpLeft] [bit] NULL,
	[IsNoticeServed] [bit] NULL,
	[IsFitToBeHired] [bit] NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpExitDetails] PRIMARY KEY CLUSTERED 
(
	[EmpExitId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpFamilyDetails]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpFamilyDetails](
	[EmpFamilyMemberId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[Name] [varchar](50) NULL,
	[DOB] [varchar](50) NULL,
	[Age] [int] NULL,
	[Gender] [varchar](50) NULL,
	[BloodGroup] [varchar](50) NULL,
	[Relations] [varchar](50) NULL,
	[Address] [varchar](max) NULL,
	[Profession] [varchar](50) NULL,
	[Nationality] [varchar](50) NULL,
	[Country] [varchar](50) NULL,
	[State] [varchar](50) NULL,
	[Mobile] [varchar](50) NULL,
	[Remarks] [varchar](max) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpFamilyDetails] PRIMARY KEY CLUSTERED 
(
	[EmpFamilyMemberId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpGrades]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpGrades](
	[GradeId] [int] IDENTITY(1,1) NOT NULL,
	[Grade] [varchar](50) NULL,
	[GradeLevel] [int] NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[CompanyId] [int] NULL,
	[IsActive] [bit] NULL,
 CONSTRAINT [PK_usp_EmpGrades] PRIMARY KEY CLUSTERED 
(
	[GradeId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpHolidays]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpHolidays](
	[HolidayId] [int] IDENTITY(1,1) NOT NULL,
	[Day] [varchar](50) NULL,
	[Date] [varchar](50) NULL,
	[Holiday] [varchar](50) NULL,
	[CompanyId] [int] NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[IsActive] [bit] NULL,
 CONSTRAINT [PK_EmpHolidays] PRIMARY KEY CLUSTERED 
(
	[HolidayId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpLearning]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpLearning](
	[EmpLearningId] [int] IDENTITY(1,1) NOT NULL,
	[EmpID] [int] NOT NULL,
	[Min] [decimal](18, 2) NOT NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDatetime] [varchar](50) NULL,
	[ModifiedDatetime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpLearning] PRIMARY KEY CLUSTERED 
(
	[EmpLearningId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpLeave]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpLeave](
	[LeaveId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[CompanyId] [int] NULL,
	[LeaveStartDate] [date] NOT NULL,
	[LeaveEndDate] [date] NOT NULL,
	[NoOfDays] [decimal](18, 2) NOT NULL,
	[Reason] [nvarchar](250) NOT NULL,
	[IsApproved] [bit] NOT NULL,
	[ApproverEmpId] [int] NOT NULL,
	[IsRejected] [bit] NOT NULL,
	[Approver] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDatetime] [varchar](50) NULL,
	[ModifiedDatetime] [varchar](50) NULL,
	[LeaveType] [varchar](50) NULL,
 CONSTRAINT [PK_EmpLeaves] PRIMARY KEY CLUSTERED 
(
	[LeaveId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpLeaveMaster]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpLeaveMaster](
	[LeaveMasterId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[LeaveEarned] [numeric](18, 2) NOT NULL,
	[LeaveTaken] [numeric](18, 2) NOT NULL,
	[LeaveRemaining] [numeric](18, 2) NOT NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDatetime] [varchar](50) NULL,
	[ModifiedDatetime] [varchar](50) NULL,
	[CompanyId] [int] NULL,
 CONSTRAINT [PK_EmpLeaveMaster] PRIMARY KEY CLUSTERED 
(
	[LeaveMasterId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[Employee]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[Employee](
	[EmpId] [int] IDENTITY(1,1) NOT NULL,
	[Name] [varchar](max) NULL,
	[FatherName] [varchar](max) NULL,
	[DateOfBirth] [varchar](50) NULL,
	[BloodGroup] [varchar](50) NULL,
	[Gender] [varchar](50) NULL,
	[MaritialStatus] [varchar](50) NULL,
	[SpouseName] [varchar](max) NULL,
	[Mobile] [varchar](50) NULL,
	[Email] [varchar](max) NULL,
	[CommunicationAddr] [varchar](max) NULL,
	[PermanentAddr] [varchar](max) NULL,
	[City] [varchar](50) NULL,
	[Pincode] [varchar](50) NULL,
	[State] [varchar](50) NULL,
	[PersonalEmail] [varchar](max) NULL,
	[MaritialDate] [varchar](50) NULL,
	[perEqualsCommAddr] [bit] NULL,
	[AadhaarNo] [varchar](50) NULL,
	[DrivingLicence] [varchar](50) NULL,
	[VoterId] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[CompanyId] [int] NULL,
 CONSTRAINT [PK_EmpPersonalDetails] PRIMARY KEY CLUSTERED 
(
	[EmpId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmployeeStatus]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmployeeStatus](
	[StatusId] [int] IDENTITY(1,1) NOT NULL,
	[EmpStatus] [varchar](400) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
 CONSTRAINT [PK_usp_EmployeeStatus] PRIMARY KEY CLUSTERED 
(
	[StatusId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpNominations]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpNominations](
	[EmpNominiId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[EmpFamilyMemberId] [int] NOT NULL,
	[NominiFor] [varchar](50) NULL,
	[IsMinor] [bit] NULL,
	[GuardianName] [varchar](50) NULL,
	[GurdatianRelation] [varchar](50) NULL,
	[Address] [varchar](max) NULL,
	[Country] [varchar](50) NULL,
	[State] [varchar](50) NULL,
	[Mobile] [varchar](50) NULL,
	[Email] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpNominations] PRIMARY KEY CLUSTERED 
(
	[EmpNominiId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpPassports]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpPassports](
	[passTblId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[Name] [varchar](50) NULL,
	[FirstName] [varchar](max) NULL,
	[MiddleName] [varchar](max) NULL,
	[LastName] [varchar](max) NULL,
	[AddrLine1] [varchar](max) NULL,
	[AddrLine2] [varchar](max) NULL,
	[AddrLine3] [varchar](max) NULL,
	[CountryId] [int] NOT NULL,
	[PassportNo] [varchar](max) NULL,
	[PassportType] [varchar](50) NULL,
	[IssuePlace] [varchar](max) NULL,
	[IssueDate] [varchar](50) NULL,
	[ValidTill] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpPassports] PRIMARY KEY CLUSTERED 
(
	[passTblId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpPayRollDetails]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpPayRollDetails](
	[EmpPayId] [int] IDENTITY(1,1) NOT NULL,
	[PayRollStartDate] [varchar](50) NULL,
	[PANNumber] [varchar](50) NULL,
	[PFNumber] [varchar](50) NULL,
	[ESINumber] [varchar](50) NULL,
	[PaymentModeId] [int] NOT NULL,
	[EmpId] [int] NOT NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpPayRollDetails] PRIMARY KEY CLUSTERED 
(
	[EmpPayId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpPosHistoryDepartment]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpPosHistoryDepartment](
	[DeptHisId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[DepartmentId] [int] NOT NULL,
	[DepFrom] [varchar](50) NULL,
	[DepTo] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpPosHistoryDepartment] PRIMARY KEY CLUSTERED 
(
	[DeptHisId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpPosHistoryDesignation]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpPosHistoryDesignation](
	[DesHisId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[DesignationId] [int] NOT NULL,
	[DesFrom] [varchar](50) NULL,
	[DesTo] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpPosHistoryDesignation] PRIMARY KEY CLUSTERED 
(
	[DesHisId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpPosHistoryGrade]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpPosHistoryGrade](
	[GrdHisId] [int] IDENTITY(1,1) NOT NULL,
	[GradeId] [int] NOT NULL,
	[EmpId] [int] NOT NULL,
	[GrdFrom] [varchar](50) NULL,
	[GrdTo] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpPosHistoryGrade] PRIMARY KEY CLUSTERED 
(
	[GrdHisId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpPosHistoryLocation]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpPosHistoryLocation](
	[LocHisId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[Location] [varchar](50) NULL,
	[LocFrom] [varchar](50) NULL,
	[LocTo] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpPosHistoryLocation] PRIMARY KEY CLUSTERED 
(
	[LocHisId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpPreviousCompany]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpPreviousCompany](
	[PrevEmpTableId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[FromDate] [varchar](50) NULL,
	[ToDate] [varchar](50) NULL,
	[Designation] [varchar](50) NOT NULL,
	[CompanyName] [varchar](max) NULL,
	[CompanyAddress] [varchar](max) NULL,
	[NatureOfDuty] [varchar](max) NULL,
	[LeavingReason] [varchar](max) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpPreviousCompany] PRIMARY KEY CLUSTERED 
(
	[PrevEmpTableId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpProfessionalDetails]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpProfessionalDetails](
	[EmpProId] [int] IDENTITY(1,1) NOT NULL,
	[EmployeeCode] [varchar](50) NULL,
	[DateOfJoining] [varchar](50) NULL,
	[StatusId] [int] NOT NULL,
	[DesignationId] [int] NOT NULL,
	[DepartmentId] [int] NOT NULL,
	[GradeId] [int] NOT NULL,
	[ProbationPeriod] [int] NOT NULL,
	[ConfirmationDate] [varchar](50) NULL,
	[Location] [varchar](50) NULL,
	[ReportingManagerId] [int] NULL,
	[NotificationPeriod] [int] NULL,
	[EmpId] [int] NOT NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[RelievedDate] [varchar](50) NULL,
 CONSTRAINT [PK_EmpProfessionalDetails] PRIMARY KEY CLUSTERED 
(
	[EmpProId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpProfilePics]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpProfilePics](
	[ImageId] [int] IDENTITY(1,1) NOT NULL,
	[ImageName] [varchar](50) NOT NULL,
	[EmpId] [int] NOT NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpProfilePics] PRIMARY KEY CLUSTERED 
(
	[ImageId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpProjectAssignment]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpProjectAssignment](
	[ProjectAssignmentId] [int] IDENTITY(1,1) NOT NULL,
	[ProjectId] [int] NOT NULL,
	[EmpId] [int] NOT NULL,
	[EffectiveDate] [datetime] NOT NULL,
	[EndDate] [datetime] NOT NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpProjectAssignment] PRIMARY KEY CLUSTERED 
(
	[ProjectAssignmentId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpResignationDetails]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpResignationDetails](
	[EmpResDetTblId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[SeperationModeId] [int] NOT NULL,
	[SubmittedDate] [varchar](50) NULL,
	[TentativeLeavingDate] [varchar](50) NULL,
	[IsNoticeRequired] [bit] NULL,
	[NoticeShort] [int] NULL,
	[Remarks] [varchar](max) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpResignationDetails] PRIMARY KEY CLUSTERED 
(
	[EmpResDetTblId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpSeperationMode]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpSeperationMode](
	[SeperationModeId] [int] IDENTITY(1,1) NOT NULL,
	[SeperationMode] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpSeperationMode] PRIMARY KEY CLUSTERED 
(
	[SeperationModeId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpTimesheetEntry]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpTimesheetEntry](
	[TimesheetEntryId] [int] IDENTITY(1,1) NOT NULL,
	[EmpID] [int] NOT NULL,
	[EntryDate] [date] NOT NULL,
	[ProjectName] [nvarchar](50) NOT NULL,
	[Task] [nvarchar](500) NOT NULL,
	[Hours] [decimal](18, 2) NOT NULL,
	[PercentageOfCompletion] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDatetime] [varchar](50) NULL,
	[ModifiedDatetime] [varchar](50) NULL,
	[CompanyId] [int] NULL,
 CONSTRAINT [PK_EmpTimesheetEntry] PRIMARY KEY CLUSTERED 
(
	[TimesheetEntryId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpTimesheetMaster]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpTimesheetMaster](
	[TimesheetId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[CompanyId] [int] NULL,
	[Date] [date] NOT NULL,
	[TotalLoggedHours] [decimal](18, 2) NOT NULL,
	[IsApproved] [bit] NOT NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDatetime] [varchar](50) NULL,
	[ModifiedDatetime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpTimesheetMaster] PRIMARY KEY CLUSTERED 
(
	[TimesheetId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpVisas]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpVisas](
	[VisaTblId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[Name] [varchar](50) NULL,
	[CountryId] [int] NOT NULL,
	[VisaTypeId] [int] NOT NULL,
	[VisaNo] [varchar](50) NULL,
	[IssueDate] [varchar](50) NULL,
	[ValidTill] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpVisas] PRIMARY KEY CLUSTERED 
(
	[VisaTblId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[EmpVisaTypes]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[EmpVisaTypes](
	[VisaTypeId] [int] IDENTITY(1,1) NOT NULL,
	[VisaType] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpVisaTypes] PRIMARY KEY CLUSTERED 
(
	[VisaTypeId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[Homewidget]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[Homewidget](
	[HomewidgetID] [int] IDENTITY(1,1) NOT NULL,
	[WidgetID] [int] NOT NULL,
	[Contentinfo] [varchar](max) NULL,
	[ImageName] [varchar](250) NULL,
	[Isactive] [bit] NOT NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[CompanyId] [int] NULL,
 CONSTRAINT [PK_Homewidget_1] PRIMARY KEY CLUSTERED 
(
	[HomewidgetID] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [dbo].[PaymentMode]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[PaymentMode](
	[PaymentModeId] [int] IDENTITY(1,1) NOT NULL,
	[PaymentMode] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_usp_PaymentMode] PRIMARY KEY CLUSTERED 
(
	[PaymentModeId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[PayrollDates]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[PayrollDates](
	[PayRollDateId] [int] IDENTITY(1,1) NOT NULL,
	[MonthYear] [varchar](50) NULL,
	[CompanyId] [int] NULL,
	[Date] [datetime] NULL,
 CONSTRAINT [PK_PayrollDates] PRIMARY KEY CLUSTERED 
(
	[PayRollDateId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[ProjectMaster]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[ProjectMaster](
	[ProjectId] [int] IDENTITY(1,1) NOT NULL,
	[ProjectCode] [nvarchar](50) NOT NULL,
	[ProjectName] [nvarchar](50) NOT NULL,
	[ClientName] [nvarchar](50) NULL,
	[ClientAddress] [nvarchar](250) NULL,
	[ClientPhoneNumber] [nvarchar](50) NULL,
	[StartDate] [datetime] NULL,
	[EndDate] [datetime] NULL,
	[IsActive] [bit] NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[CompanyId] [int] NULL,
	[EstimatedTime] [varchar](50) NULL,
	[ProjectDescription] [nvarchar](250) NULL,
 CONSTRAINT [PK_ProjectMaster] PRIMARY KEY CLUSTERED 
(
	[ProjectId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[Salaryadvance]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[Salaryadvance](
	[Saladvid] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[AdvanceAmount] [float] NULL,
	[Reason] [varchar](50) NULL,
	[Term] [varchar](50) NULL,
	[Comments] [varchar](max) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[AttachmentName] [varchar](50) NULL,
	[IsApproved] [bit] NOT NULL,
	[IsRejected] [bit] NOT NULL,
	[ApproverEmpname] [varchar](max) NULL,
	[ComapnyId] [int] NULL,
	[ReamainingMonths] [int] NULL,
 CONSTRAINT [PK_Salaryadvance] PRIMARY KEY CLUSTERED 
(
	[Saladvid] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [dbo].[SuperUser]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[SuperUser](
	[ID] [int] IDENTITY(1,1) NOT NULL,
	[Name] [varchar](50) NULL,
	[UserName] [varchar](50) NULL,
	[Password] [varchar](50) NULL,
	[Email] [varchar](50) NULL,
	[Phone] [varchar](50) NULL,
 CONSTRAINT [PK_SuperAdmin] PRIMARY KEY CLUSTERED 
(
	[ID] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [dbo].[Widget]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[Widget](
	[WidgetID] [int] NOT NULL,
	[Widgetname] [varchar](50) NULL,
 CONSTRAINT [PK_Widget] PRIMARY KEY CLUSTERED 
(
	[WidgetID] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [LOGIN].[LoginDetails]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [LOGIN].[LoginDetails](
	[LoginDetailId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[RoleTypeId] [int] NOT NULL,
	[UserName] [varchar](max) NULL,
	[Password] [varchar](50) NULL,
	[IsActive] [bit] NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[IsLogin] [bit] NULL,
 CONSTRAINT [PK_LoginDetails] PRIMARY KEY CLUSTERED 
(
	[LoginDetailId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [LOGIN].[RoleType]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [LOGIN].[RoleType](
	[RoleTypeId] [int] IDENTITY(1,1) NOT NULL,
	[Description] [varchar](50) NULL,
	[createdUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_RoleType] PRIMARY KEY CLUSTERED 
(
	[RoleTypeId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[ComponentGroups]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[ComponentGroups](
	[GroupId] [int] IDENTITY(1,1) NOT NULL,
	[GroupName] [nvarchar](50) NULL,
	[CreatedUserName] [nvarchar](50) NULL,
	[ModifiedUserName] [nvarchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_ComponentGroups] PRIMARY KEY CLUSTERED 
(
	[GroupId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[DeductionsMaxLimit]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[DeductionsMaxLimit](
	[DeductionMaxLimitId] [int] IDENTITY(1,1) NOT NULL,
	[ITDFormID] [int] NOT NULL,
	[GroupId] [int] NOT NULL,
	[Amount] [float] NULL,
	[CreatedUserName] [nvarchar](50) NULL,
	[ModifiedUserName] [nvarchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_DeductionsMaxLimit] PRIMARY KEY CLUSTERED 
(
	[DeductionMaxLimitId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[EmpLOP]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[EmpLOP](
	[LOPId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[LOPDays] [float] NULL,
	[LOPAmount] [float] NULL,
	[WorkingDays] [float] NULL,
	[MonthYear] [varchar](50) NULL,
	[AssesmentEndMonthYear] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_EmpLOP] PRIMARY KEY CLUSTERED 
(
	[LOPId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[EmployeeComponents]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[EmployeeComponents](
	[EmployeeComponentId] [int] IDENTITY(1,1) NOT NULL,
	[Description] [varchar](50) NULL,
	[GroupId] [int] NOT NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CompanyId] [int] NULL,
	[IsActive] [bit] NULL,
 CONSTRAINT [PK_EmployeeComponents] PRIMARY KEY CLUSTERED 
(
	[EmployeeComponentId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[ExcemptionItems]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[ExcemptionItems](
	[ExcemptionItemId] [int] IDENTITY(1,1) NOT NULL,
	[Item] [varchar](max) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_ExcemptionItems] PRIMARY KEY CLUSTERED 
(
	[ExcemptionItemId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [PAY].[Excemptions]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[Excemptions](
	[ExcemptionId] [int] IDENTITY(1,1) NOT NULL,
	[ExcemptionItemId] [int] NOT NULL,
	[EmpId] [int] NOT NULL,
	[Amount] [float] NULL,
	[MonthYear] [varchar](50) NULL,
	[AssesmentEndMonthYear] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_Excemptions] PRIMARY KEY CLUSTERED 
(
	[ExcemptionId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[ITDeclarationSettings]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[ITDeclarationSettings](
	[ITDecSettingsId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[IsNewRegime] [int] NOT NULL,
	[AssessmentEndMonthYear] [varchar](50) NOT NULL,
 CONSTRAINT [PK_Pay.ITDeclarationSettings] PRIMARY KEY CLUSTERED 
(
	[ITDecSettingsId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[ITDeductionForms]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[ITDeductionForms](
	[ITDFormId] [int] IDENTITY(1,1) NOT NULL,
	[FormField] [nvarchar](max) NULL,
	[GroupId] [int] NOT NULL,
	[CreatedUserName] [nvarchar](50) NULL,
	[ModifiedUserName] [nvarchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_ITDeductionForms] PRIMARY KEY CLUSTERED 
(
	[ITDFormId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [PAY].[ITDeductions]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[ITDeductions](
	[ITDeductionId] [int] IDENTITY(1,1) NOT NULL,
	[ITDFormId] [int] NOT NULL,
	[Amount] [float] NULL,
	[EmpId] [int] NOT NULL,
	[GroupId] [int] NOT NULL,
	[MonthYear] [nvarchar](50) NULL,
	[Flag] [bit] NULL,
	[Lock] [bit] NULL,
	[AssesmentEndMonthYear] [nvarchar](50) NULL,
	[CreatedUserName] [nvarchar](50) NULL,
	[ModifiedUserName] [nvarchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_ITDeductions] PRIMARY KEY CLUSTERED 
(
	[ITDeductionId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[ITProof]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[ITProof](
	[ITProofId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[Component] [varchar](50) NOT NULL,
	[DeclaredAmt] [int] NOT NULL,
	[ProofAmt] [int] NOT NULL,
	[VerifiedAmt] [int] NULL,
	[FileName] [varchar](100) NOT NULL,
	[FilePath] [varchar](250) NOT NULL,
	[AssessmentEndMonthYear] [varchar](50) NOT NULL,
	[LastUploadedTime] [datetime] NOT NULL,
	[IsVerified] [bit] NOT NULL,
	[Comments] [varchar](250) NULL,
	[VerifiedTime] [datetime] NULL,
	[VerifiedBy] [varchar](50) NULL,
 CONSTRAINT [PK_Pay.ITProof] PRIMARY KEY CLUSTERED 
(
	[ITProofId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[ITSlabs]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[ITSlabs](
	[ITSlabId] [int] IDENTITY(1,1) NOT NULL,
	[ITSlabStart] [varchar](50) NULL,
	[ITSlabEnd] [varchar](50) NULL,
	[TaxPercentage] [float] NULL,
	[GroupId] [int] NOT NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
 CONSTRAINT [PK_ITSlabs] PRIMARY KEY CLUSTERED 
(
	[ITSlabId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[ITStatement]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[ITStatement](
	[ITStatmentId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[ITStatementComponentId] [int] NOT NULL,
	[Amount] [float] NULL,
	[MonthYear] [varchar](50) NULL,
	[AssesmentEndMonthYear] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifedUserName] [varchar](50) NULL,
 CONSTRAINT [PK_ITStatement] PRIMARY KEY CLUSTERED 
(
	[ITStatmentId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[ITStatementComponents]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[ITStatementComponents](
	[ITSatementComponentId] [int] IDENTITY(1,1) NOT NULL,
	[Description] [varchar](max) NULL,
	[GroupId] [int] NOT NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_ITStatementComponents] PRIMARY KEY CLUSTERED 
(
	[ITSatementComponentId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [PAY].[MasterCTCSplitups]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[MasterCTCSplitups](
	[MasterCTCSplitupId] [int] IDENTITY(1,1) NOT NULL,
	[Type] [nvarchar](max) NULL,
	[Value] [float] NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[CompanyId] [int] NULL,
	[MinVal] [float] NULL,
	[MaxVal] [float] NULL,
 CONSTRAINT [PK_MasterCTCSplitups] PRIMARY KEY CLUSTERED 
(
	[MasterCTCSplitupId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [PAY].[OtherIncome]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[OtherIncome](
	[OtherIncomeId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[Particulars] [nvarchar](max) NULL,
	[Amount] [float] NULL,
	[Notes] [nvarchar](max) NULL,
	[MonthYear] [nvarchar](50) NULL,
	[AssesmentEndMonthYear] [nvarchar](50) NULL,
	[CreatedUserName] [nvarchar](50) NULL,
	[ModifiedUserName] [nvarchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_OtherIncome] PRIMARY KEY CLUSTERED 
(
	[OtherIncomeId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [PAY].[OtherSalaryComponents]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[OtherSalaryComponents](
	[OtherSalaryComponentId] [int] IDENTITY(1,1) NOT NULL,
	[SalaryComponentId] [int] NOT NULL,
	[EmpId] [int] NOT NULL,
	[Amount] [float] NULL,
	[MonthYear] [nvarchar](50) NULL,
	[AssesmentEndMonthYear] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_OtherSalaryComponents] PRIMARY KEY CLUSTERED 
(
	[OtherSalaryComponentId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[PayError]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[PayError](
	[PayRollError] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[MonthYear] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
 CONSTRAINT [PK_PayError] PRIMARY KEY CLUSTERED 
(
	[PayRollError] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[PaySettings]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[PaySettings](
	[PaySettingsId] [int] IDENTITY(1,1) NOT NULL,
	[Name] [varchar](50) NULL,
	[IsLocked] [bit] NULL,
	[CompanyId] [int] NOT NULL,
	[MonthYear] [varchar](50) NULL,
 CONSTRAINT [PK_Pay.PaySettings] PRIMARY KEY CLUSTERED 
(
	[PaySettingsId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[PaySlipComponents]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[PaySlipComponents](
	[PaySlipComponentId] [int] IDENTITY(1,1) NOT NULL,
	[SalaryComponentId] [int] NOT NULL,
	[GroupId] [int] NOT NULL,
	[EmpId] [int] NOT NULL,
	[Amount] [float] NULL,
	[MonthYear] [varchar](50) NULL,
	[AssesmentEndMonthYear] [varchar](50) NULL,
	[Status] [bit] NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_PaySlip] PRIMARY KEY CLUSTERED 
(
	[PaySlipComponentId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[PaySlipEmpComponents]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[PaySlipEmpComponents](
	[PaySlipEmpComponentId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[EmployeeComponentId] [int] NOT NULL,
	[GroupId] [int] NOT NULL,
	[Value] [varchar](max) NULL,
	[MonthYear] [varchar](50) NULL,
	[AssesmentEndMonthYear] [varchar](50) NULL,
	[Status] [bit] NOT NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_PaySlipEmpComponents] PRIMARY KEY CLUSTERED 
(
	[PaySlipEmpComponentId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [PAY].[PaySlips]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[PaySlips](
	[PaySlipId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[NetPay] [float] NULL,
	[Flag] [bit] NULL,
	[TotalEarnings] [float] NULL,
	[TotalDeductions] [float] NULL,
	[MonthlyCTCFraction] [float] NULL,
	[MonthYear] [varchar](50) NULL,
	[AssesmentEndMonthYear] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
 CONSTRAINT [PK_PaySlip_1] PRIMARY KEY CLUSTERED 
(
	[PaySlipId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[PFContributionSettings]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[PFContributionSettings](
	[PfSettingsId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[IsAsPerBasic] [int] NOT NULL,
	[AssessmentEndMonthYear] [varchar](50) NOT NULL,
 CONSTRAINT [PK_Pay.PFContributionSettings] PRIMARY KEY CLUSTERED 
(
	[PfSettingsId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[PFSlabs]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[PFSlabs](
	[PFSlabId] [int] IDENTITY(1,1) NOT NULL,
	[SlabStart] [varchar](50) NULL,
	[SlabEnd] [varchar](50) NULL,
	[TaxRupee] [float] NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_PFSlabs] PRIMARY KEY CLUSTERED 
(
	[PFSlabId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[PreEmpSalary]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[PreEmpSalary](
	[PreEmpSalaryId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[IncomeAfterExcemption] [float] NULL,
	[PF] [float] NULL,
	[PT] [float] NULL,
	[RawTax] [float] NULL,
	[Sucharge] [float] NULL,
	[EducationalCess] [float] NULL,
	[Notes] [nvarchar](max) NULL,
	[MonthYear] [nvarchar](50) NULL,
	[AssesmentEndMonthYear] [nvarchar](50) NULL,
	[CreatedUserName] [nvarchar](50) NULL,
	[ModifiedUserName] [nvarchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_PreEmpSalary] PRIMARY KEY CLUSTERED 
(
	[PreEmpSalaryId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [PAY].[SalaryComponents]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[SalaryComponents](
	[SalaryComponentId] [int] IDENTITY(1,1) NOT NULL,
	[Description] [nvarchar](max) NULL,
	[GroupId] [int] NOT NULL,
	[CreatedUserName] [nvarchar](50) NULL,
	[ModifiedUserName] [nvarchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_SalaryComponents] PRIMARY KEY CLUSTERED 
(
	[SalaryComponentId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
/****** Object:  Table [PAY].[SalaryDeductions]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[SalaryDeductions](
	[SalaryDeductionId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[SalaryComponentId] [int] NOT NULL,
	[Amount] [float] NULL,
	[MonthYear] [nvarchar](50) NULL,
	[AssesmentEndMonthYear] [varchar](50) NULL,
	[CreatedUserName] [nvarchar](50) NULL,
	[ModifiedUserName] [nvarchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_SalaryDeductions] PRIMARY KEY CLUSTERED 
(
	[SalaryDeductionId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[SalaryMaster]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[SalaryMaster](
	[SalaryMasterId] [int] IDENTITY(1,1) NOT NULL,
	[SalaryComponentId] [int] NOT NULL,
	[Amount] [float] NULL,
	[EmpId] [int] NOT NULL,
	[MonthYear] [nvarchar](50) NULL,
	[Flag] [bit] NULL,
	[CreatedUserName] [nvarchar](50) NULL,
	[ModifiedUserName] [nvarchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_SalaryMaster] PRIMARY KEY CLUSTERED 
(
	[SalaryMasterId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[SalaryMasterMonthly]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[SalaryMasterMonthly](
	[SalaryMasterMonthlyId] [int] IDENTITY(1,1) NOT NULL,
	[SalaryComponentId] [int] NOT NULL,
	[Amount] [float] NULL,
	[EmpId] [int] NOT NULL,
	[MonthYear] [nvarchar](50) NULL,
	[AssesmentEndMonthYear] [nvarchar](50) NULL,
	[Flag] [bit] NULL,
	[CreatedUserName] [nvarchar](50) NULL,
	[ModifiedUserName] [nvarchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_SalaryMasterMonthly] PRIMARY KEY CLUSTERED 
(
	[SalaryMasterMonthlyId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [PAY].[TaxHistory]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [PAY].[TaxHistory](
	[TaxHistoryId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[AssesmentEndMonthYear] [varchar](50) NULL,
	[MonthYear] [varchar](50) NULL,
	[MonthlyTax] [float] NULL,
	[CreatedUserName] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
 CONSTRAINT [PK_TaxHistory] PRIMARY KEY CLUSTERED 
(
	[TaxHistoryId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [SUPPORT].[TicketHandlers]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [SUPPORT].[TicketHandlers](
	[HandlersId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[DepartmentId] [int] NOT NULL,
	[Email] [varchar](50) NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
 CONSTRAINT [PK_TicketHandlers] PRIMARY KEY CLUSTERED 
(
	[HandlersId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY]
GO
/****** Object:  Table [SUPPORT].[Tickets]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [SUPPORT].[Tickets](
	[TicketId] [int] IDENTITY(1,1) NOT NULL,
	[EmpId] [int] NOT NULL,
	[RequestCode] [varchar](50) NOT NULL,
	[DepartmentId] [int] NOT NULL,
	[Subject] [varchar](max) NULL,
	[Type] [varchar](50) NULL,
	[Description] [varchar](max) NULL,
	[Status] [varchar](50) NULL,
	[Initial] [bit] NULL,
	[RepliedEmpId] [int] NOT NULL,
	[CreatedDateTime] [varchar](50) NULL,
	[ModifiedDateTime] [varchar](50) NULL,
	[ModifiedUserName] [varchar](50) NULL,
	[CreatedUserName] [varchar](50) NULL,
	[CompanyId] [int] NULL,
	[AttachmentName] [varchar](max) NULL,
 CONSTRAINT [PK_Tickets_1] PRIMARY KEY CLUSTERED 
(
	[TicketId] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, IGNORE_DUP_KEY = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON) ON [PRIMARY]
) ON [PRIMARY] TEXTIMAGE_ON [PRIMARY]
GO
ALTER TABLE [dbo].[EmpBankAccounts] ADD  CONSTRAINT [DF_EmpBankAccounts_Flag]  DEFAULT ((0)) FOR [Flag]
GO
ALTER TABLE [dbo].[EmpLeave] ADD  CONSTRAINT [DF_EmpLeaves_IsApproved]  DEFAULT ((0)) FOR [IsApproved]
GO
ALTER TABLE [dbo].[EmpLeave] ADD  CONSTRAINT [DF_EmpLeave_IsRejected]  DEFAULT ((0)) FOR [IsRejected]
GO
ALTER TABLE [dbo].[EmpLeaveMaster] ADD  CONSTRAINT [DF_EmpLeaveMaster_LeaveEarned]  DEFAULT ((0)) FOR [LeaveEarned]
GO
ALTER TABLE [dbo].[EmpLeaveMaster] ADD  CONSTRAINT [DF_EmpLeaveMaster_LeaveTaken]  DEFAULT ((0)) FOR [LeaveTaken]
GO
ALTER TABLE [dbo].[EmpLeaveMaster] ADD  CONSTRAINT [DF_EmpLeaveMaster_LeaveRemaining]  DEFAULT ((0)) FOR [LeaveRemaining]
GO
ALTER TABLE [dbo].[EmpTimesheetMaster] ADD  CONSTRAINT [DF_EmpTimesheetMaster_IsApproved]  DEFAULT ((0)) FOR [IsApproved]
GO
ALTER TABLE [dbo].[AssetsForEmployee]  WITH CHECK ADD  CONSTRAINT [FK_AssetsForEmployee_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[AssetsForEmployee] CHECK CONSTRAINT [FK_AssetsForEmployee_Employee]
GO
ALTER TABLE [dbo].[Banks]  WITH CHECK ADD  CONSTRAINT [FK_Banks_Company] FOREIGN KEY([CompanyId])
REFERENCES [dbo].[Company] ([CompanyId])
GO
ALTER TABLE [dbo].[Banks] CHECK CONSTRAINT [FK_Banks_Company]
GO
ALTER TABLE [dbo].[CompanyPolicy]  WITH CHECK ADD  CONSTRAINT [FK_CompanyPolicy_Company] FOREIGN KEY([CompanyId])
REFERENCES [dbo].[Company] ([CompanyId])
GO
ALTER TABLE [dbo].[CompanyPolicy] CHECK CONSTRAINT [FK_CompanyPolicy_Company]
GO
ALTER TABLE [dbo].[CompanySeal]  WITH CHECK ADD  CONSTRAINT [FK_CompanySeal_Company] FOREIGN KEY([CompanyId])
REFERENCES [dbo].[Company] ([CompanyId])
GO
ALTER TABLE [dbo].[CompanySeal] CHECK CONSTRAINT [FK_CompanySeal_Company]
GO
ALTER TABLE [dbo].[CompanySettings]  WITH CHECK ADD  CONSTRAINT [FK_CompanySettings_Company] FOREIGN KEY([CompanyId])
REFERENCES [dbo].[Company] ([CompanyId])
GO
ALTER TABLE [dbo].[CompanySettings] CHECK CONSTRAINT [FK_CompanySettings_Company]
GO
ALTER TABLE [dbo].[CompanySettings]  WITH CHECK ADD  CONSTRAINT [FK_CompanySettings_CompanySettings] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[CompanySettings] CHECK CONSTRAINT [FK_CompanySettings_CompanySettings]
GO
ALTER TABLE [dbo].[Countries]  WITH CHECK ADD  CONSTRAINT [FK_Countries_Company] FOREIGN KEY([CompanyId])
REFERENCES [dbo].[Company] ([CompanyId])
GO
ALTER TABLE [dbo].[Countries] CHECK CONSTRAINT [FK_Countries_Company]
GO
ALTER TABLE [dbo].[DepartmentEmails]  WITH CHECK ADD  CONSTRAINT [FK_DepartmentEmails_Company] FOREIGN KEY([CompanyId])
REFERENCES [dbo].[Company] ([CompanyId])
GO
ALTER TABLE [dbo].[DepartmentEmails] CHECK CONSTRAINT [FK_DepartmentEmails_Company]
GO
ALTER TABLE [dbo].[DepartmentEmails]  WITH CHECK ADD  CONSTRAINT [FK_DepartmentEmails_Departments] FOREIGN KEY([DepartmentId])
REFERENCES [dbo].[Departments] ([DepartmentId])
GO
ALTER TABLE [dbo].[DepartmentEmails] CHECK CONSTRAINT [FK_DepartmentEmails_Departments]
GO
ALTER TABLE [dbo].[Departments]  WITH CHECK ADD  CONSTRAINT [FK_Departments_Company] FOREIGN KEY([CompanyId])
REFERENCES [dbo].[Company] ([CompanyId])
GO
ALTER TABLE [dbo].[Departments] CHECK CONSTRAINT [FK_Departments_Company]
GO
ALTER TABLE [dbo].[EmpBankAccounts]  WITH CHECK ADD  CONSTRAINT [FK_EmpBankAccounts_Employee] FOREIGN KEY([PaymentModeId])
REFERENCES [dbo].[PaymentMode] ([PaymentModeId])
GO
ALTER TABLE [dbo].[EmpBankAccounts] CHECK CONSTRAINT [FK_EmpBankAccounts_Employee]
GO
ALTER TABLE [dbo].[EmpBankAccounts]  WITH CHECK ADD  CONSTRAINT [FK_EmpBankAccounts_Employee1] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpBankAccounts] CHECK CONSTRAINT [FK_EmpBankAccounts_Employee1]
GO
ALTER TABLE [dbo].[EmpDesignation]  WITH CHECK ADD  CONSTRAINT [FK_EmpDesignation_Company] FOREIGN KEY([CompanyId])
REFERENCES [dbo].[Company] ([CompanyId])
GO
ALTER TABLE [dbo].[EmpDesignation] CHECK CONSTRAINT [FK_EmpDesignation_Company]
GO
ALTER TABLE [dbo].[EmpDocuments]  WITH CHECK ADD  CONSTRAINT [FK_EmpDocuments_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpDocuments] CHECK CONSTRAINT [FK_EmpDocuments_Employee]
GO
ALTER TABLE [dbo].[EmpEducationalDetials]  WITH CHECK ADD  CONSTRAINT [FK_EmpEducationalDetials_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpEducationalDetials] CHECK CONSTRAINT [FK_EmpEducationalDetials_Employee]
GO
ALTER TABLE [dbo].[EmpExitDetails]  WITH CHECK ADD  CONSTRAINT [FK_EmpExitDetails_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpExitDetails] CHECK CONSTRAINT [FK_EmpExitDetails_Employee]
GO
ALTER TABLE [dbo].[EmpFamilyDetails]  WITH CHECK ADD  CONSTRAINT [FK_EmpFamilyDetails_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpFamilyDetails] CHECK CONSTRAINT [FK_EmpFamilyDetails_Employee]
GO
ALTER TABLE [dbo].[EmpGrades]  WITH CHECK ADD  CONSTRAINT [FK_EmpGrades_Company] FOREIGN KEY([CompanyId])
REFERENCES [dbo].[Company] ([CompanyId])
GO
ALTER TABLE [dbo].[EmpGrades] CHECK CONSTRAINT [FK_EmpGrades_Company]
GO
ALTER TABLE [dbo].[EmpHolidays]  WITH CHECK ADD  CONSTRAINT [FK_EmpHolidays_EmpHolidays] FOREIGN KEY([CompanyId])
REFERENCES [dbo].[Company] ([CompanyId])
GO
ALTER TABLE [dbo].[EmpHolidays] CHECK CONSTRAINT [FK_EmpHolidays_EmpHolidays]
GO
ALTER TABLE [dbo].[EmpLearning]  WITH CHECK ADD  CONSTRAINT [FK_EmpLearning_Employee] FOREIGN KEY([EmpID])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpLearning] CHECK CONSTRAINT [FK_EmpLearning_Employee]
GO
ALTER TABLE [dbo].[EmpLeave]  WITH CHECK ADD  CONSTRAINT [FK_EmpLeave_Company] FOREIGN KEY([CompanyId])
REFERENCES [dbo].[Company] ([CompanyId])
GO
ALTER TABLE [dbo].[EmpLeave] CHECK CONSTRAINT [FK_EmpLeave_Company]
GO
ALTER TABLE [dbo].[EmpLeave]  WITH CHECK ADD  CONSTRAINT [FK_EmpLeaves_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpLeave] CHECK CONSTRAINT [FK_EmpLeaves_Employee]
GO
ALTER TABLE [dbo].[EmpLeaveMaster]  WITH CHECK ADD  CONSTRAINT [FK_EmpLeaveMaster_EmpLeaveMaster] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpLeaveMaster] CHECK CONSTRAINT [FK_EmpLeaveMaster_EmpLeaveMaster]
GO
ALTER TABLE [dbo].[Employee]  WITH CHECK ADD  CONSTRAINT [FK_Employee_Company] FOREIGN KEY([CompanyId])
REFERENCES [dbo].[Company] ([CompanyId])
GO
ALTER TABLE [dbo].[Employee] CHECK CONSTRAINT [FK_Employee_Company]
GO
ALTER TABLE [dbo].[EmpNominations]  WITH CHECK ADD  CONSTRAINT [FK_EmpNominations_EmpFamilyDetails] FOREIGN KEY([EmpFamilyMemberId])
REFERENCES [dbo].[EmpFamilyDetails] ([EmpFamilyMemberId])
GO
ALTER TABLE [dbo].[EmpNominations] CHECK CONSTRAINT [FK_EmpNominations_EmpFamilyDetails]
GO
ALTER TABLE [dbo].[EmpNominations]  WITH CHECK ADD  CONSTRAINT [FK_EmpNominations_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpNominations] CHECK CONSTRAINT [FK_EmpNominations_Employee]
GO
ALTER TABLE [dbo].[EmpPassports]  WITH CHECK ADD  CONSTRAINT [FK_EmpPassports_Countries] FOREIGN KEY([CountryId])
REFERENCES [dbo].[Countries] ([CountryId])
GO
ALTER TABLE [dbo].[EmpPassports] CHECK CONSTRAINT [FK_EmpPassports_Countries]
GO
ALTER TABLE [dbo].[EmpPassports]  WITH CHECK ADD  CONSTRAINT [FK_EmpPassports_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpPassports] CHECK CONSTRAINT [FK_EmpPassports_Employee]
GO
ALTER TABLE [dbo].[EmpPayRollDetails]  WITH CHECK ADD  CONSTRAINT [FK_EmpPayRollDetails_EmpPersonalDetails] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpPayRollDetails] CHECK CONSTRAINT [FK_EmpPayRollDetails_EmpPersonalDetails]
GO
ALTER TABLE [dbo].[EmpPayRollDetails]  WITH CHECK ADD  CONSTRAINT [FK_EmpPayRollDetails_PaymentMode] FOREIGN KEY([PaymentModeId])
REFERENCES [dbo].[PaymentMode] ([PaymentModeId])
GO
ALTER TABLE [dbo].[EmpPayRollDetails] CHECK CONSTRAINT [FK_EmpPayRollDetails_PaymentMode]
GO
ALTER TABLE [dbo].[EmpPosHistoryDepartment]  WITH CHECK ADD  CONSTRAINT [FK_EmpPosHistoryDepartment_Departments] FOREIGN KEY([DepartmentId])
REFERENCES [dbo].[Departments] ([DepartmentId])
GO
ALTER TABLE [dbo].[EmpPosHistoryDepartment] CHECK CONSTRAINT [FK_EmpPosHistoryDepartment_Departments]
GO
ALTER TABLE [dbo].[EmpPosHistoryDepartment]  WITH CHECK ADD  CONSTRAINT [FK_EmpPosHistoryDepartment_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpPosHistoryDepartment] CHECK CONSTRAINT [FK_EmpPosHistoryDepartment_Employee]
GO
ALTER TABLE [dbo].[EmpPosHistoryDesignation]  WITH CHECK ADD  CONSTRAINT [FK_EmpPosHistoryDesignation_EmpDesignation] FOREIGN KEY([DesignationId])
REFERENCES [dbo].[EmpDesignation] ([DesignationId])
GO
ALTER TABLE [dbo].[EmpPosHistoryDesignation] CHECK CONSTRAINT [FK_EmpPosHistoryDesignation_EmpDesignation]
GO
ALTER TABLE [dbo].[EmpPosHistoryDesignation]  WITH CHECK ADD  CONSTRAINT [FK_EmpPosHistoryDesignation_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpPosHistoryDesignation] CHECK CONSTRAINT [FK_EmpPosHistoryDesignation_Employee]
GO
ALTER TABLE [dbo].[EmpPosHistoryGrade]  WITH CHECK ADD  CONSTRAINT [FK_EmpPosHistoryGrade_EmpGrades] FOREIGN KEY([GradeId])
REFERENCES [dbo].[EmpGrades] ([GradeId])
GO
ALTER TABLE [dbo].[EmpPosHistoryGrade] CHECK CONSTRAINT [FK_EmpPosHistoryGrade_EmpGrades]
GO
ALTER TABLE [dbo].[EmpPosHistoryGrade]  WITH CHECK ADD  CONSTRAINT [FK_EmpPosHistoryGrade_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpPosHistoryGrade] CHECK CONSTRAINT [FK_EmpPosHistoryGrade_Employee]
GO
ALTER TABLE [dbo].[EmpPosHistoryLocation]  WITH CHECK ADD  CONSTRAINT [FK_EmpPosHistoryLocation_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpPosHistoryLocation] CHECK CONSTRAINT [FK_EmpPosHistoryLocation_Employee]
GO
ALTER TABLE [dbo].[EmpPreviousCompany]  WITH CHECK ADD  CONSTRAINT [FK_EmpPreviousCompany_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpPreviousCompany] CHECK CONSTRAINT [FK_EmpPreviousCompany_Employee]
GO
ALTER TABLE [dbo].[EmpProfessionalDetails]  WITH CHECK ADD  CONSTRAINT [FK_EmpProfessionalDetails_Departments] FOREIGN KEY([DepartmentId])
REFERENCES [dbo].[Departments] ([DepartmentId])
GO
ALTER TABLE [dbo].[EmpProfessionalDetails] CHECK CONSTRAINT [FK_EmpProfessionalDetails_Departments]
GO
ALTER TABLE [dbo].[EmpProfessionalDetails]  WITH CHECK ADD  CONSTRAINT [FK_EmpProfessionalDetails_EmpDesignation] FOREIGN KEY([DesignationId])
REFERENCES [dbo].[EmpDesignation] ([DesignationId])
GO
ALTER TABLE [dbo].[EmpProfessionalDetails] CHECK CONSTRAINT [FK_EmpProfessionalDetails_EmpDesignation]
GO
ALTER TABLE [dbo].[EmpProfessionalDetails]  WITH CHECK ADD  CONSTRAINT [FK_EmpProfessionalDetails_EmpGrades] FOREIGN KEY([GradeId])
REFERENCES [dbo].[EmpGrades] ([GradeId])
GO
ALTER TABLE [dbo].[EmpProfessionalDetails] CHECK CONSTRAINT [FK_EmpProfessionalDetails_EmpGrades]
GO
ALTER TABLE [dbo].[EmpProfessionalDetails]  WITH CHECK ADD  CONSTRAINT [FK_EmpProfessionalDetails_EmployeeStatus] FOREIGN KEY([StatusId])
REFERENCES [dbo].[EmployeeStatus] ([StatusId])
GO
ALTER TABLE [dbo].[EmpProfessionalDetails] CHECK CONSTRAINT [FK_EmpProfessionalDetails_EmployeeStatus]
GO
ALTER TABLE [dbo].[EmpProfessionalDetails]  WITH CHECK ADD  CONSTRAINT [FK_EmpProfessionalDetails_EmpPersonalDetails] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpProfessionalDetails] CHECK CONSTRAINT [FK_EmpProfessionalDetails_EmpPersonalDetails]
GO
ALTER TABLE [dbo].[EmpProfilePics]  WITH CHECK ADD  CONSTRAINT [FK_EmpProfilePics_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpProfilePics] CHECK CONSTRAINT [FK_EmpProfilePics_Employee]
GO
ALTER TABLE [dbo].[EmpProjectAssignment]  WITH CHECK ADD  CONSTRAINT [FK_EmpProjectAssignment_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpProjectAssignment] CHECK CONSTRAINT [FK_EmpProjectAssignment_Employee]
GO
ALTER TABLE [dbo].[EmpProjectAssignment]  WITH CHECK ADD  CONSTRAINT [FK_EmpProjectAssignment_EmpProjectAssignment] FOREIGN KEY([ProjectId])
REFERENCES [dbo].[ProjectMaster] ([ProjectId])
GO
ALTER TABLE [dbo].[EmpProjectAssignment] CHECK CONSTRAINT [FK_EmpProjectAssignment_EmpProjectAssignment]
GO
ALTER TABLE [dbo].[EmpResignationDetails]  WITH CHECK ADD  CONSTRAINT [FK_EmpResignationDetails_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpResignationDetails] CHECK CONSTRAINT [FK_EmpResignationDetails_Employee]
GO
ALTER TABLE [dbo].[EmpResignationDetails]  WITH CHECK ADD  CONSTRAINT [FK_EmpResignationDetails_EmpSeperationMode] FOREIGN KEY([SeperationModeId])
REFERENCES [dbo].[EmpSeperationMode] ([SeperationModeId])
GO
ALTER TABLE [dbo].[EmpResignationDetails] CHECK CONSTRAINT [FK_EmpResignationDetails_EmpSeperationMode]
GO
ALTER TABLE [dbo].[EmpTimesheetEntry]  WITH CHECK ADD  CONSTRAINT [FK_EmpTimesheetEntry_Company] FOREIGN KEY([CompanyId])
REFERENCES [dbo].[Company] ([CompanyId])
GO
ALTER TABLE [dbo].[EmpTimesheetEntry] CHECK CONSTRAINT [FK_EmpTimesheetEntry_Company]
GO
ALTER TABLE [dbo].[EmpTimesheetEntry]  WITH CHECK ADD  CONSTRAINT [FK_EmpTimesheetEntry_Employee] FOREIGN KEY([EmpID])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpTimesheetEntry] CHECK CONSTRAINT [FK_EmpTimesheetEntry_Employee]
GO
ALTER TABLE [dbo].[EmpTimesheetMaster]  WITH CHECK ADD  CONSTRAINT [FK_EmpTimesheetMaster_Company] FOREIGN KEY([CompanyId])
REFERENCES [dbo].[Company] ([CompanyId])
GO
ALTER TABLE [dbo].[EmpTimesheetMaster] CHECK CONSTRAINT [FK_EmpTimesheetMaster_Company]
GO
ALTER TABLE [dbo].[EmpTimesheetMaster]  WITH CHECK ADD  CONSTRAINT [FK_EmpTimesheetMaster_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpTimesheetMaster] CHECK CONSTRAINT [FK_EmpTimesheetMaster_Employee]
GO
ALTER TABLE [dbo].[EmpVisas]  WITH CHECK ADD  CONSTRAINT [FK_EmpVisas_Countries] FOREIGN KEY([CountryId])
REFERENCES [dbo].[Countries] ([CountryId])
GO
ALTER TABLE [dbo].[EmpVisas] CHECK CONSTRAINT [FK_EmpVisas_Countries]
GO
ALTER TABLE [dbo].[EmpVisas]  WITH CHECK ADD  CONSTRAINT [FK_EmpVisas_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[EmpVisas] CHECK CONSTRAINT [FK_EmpVisas_Employee]
GO
ALTER TABLE [dbo].[EmpVisas]  WITH CHECK ADD  CONSTRAINT [FK_EmpVisas_EmpVisaTypes] FOREIGN KEY([VisaTypeId])
REFERENCES [dbo].[EmpVisaTypes] ([VisaTypeId])
GO
ALTER TABLE [dbo].[EmpVisas] CHECK CONSTRAINT [FK_EmpVisas_EmpVisaTypes]
GO
ALTER TABLE [dbo].[Homewidget]  WITH CHECK ADD  CONSTRAINT [FK_Homewidget_Company] FOREIGN KEY([CompanyId])
REFERENCES [dbo].[Company] ([CompanyId])
GO
ALTER TABLE [dbo].[Homewidget] CHECK CONSTRAINT [FK_Homewidget_Company]
GO
ALTER TABLE [dbo].[Homewidget]  WITH CHECK ADD  CONSTRAINT [FK_Homewidget_Widget] FOREIGN KEY([WidgetID])
REFERENCES [dbo].[Widget] ([WidgetID])
GO
ALTER TABLE [dbo].[Homewidget] CHECK CONSTRAINT [FK_Homewidget_Widget]
GO
ALTER TABLE [dbo].[PayrollDates]  WITH CHECK ADD  CONSTRAINT [FK_PayrollDates_Company] FOREIGN KEY([CompanyId])
REFERENCES [dbo].[Company] ([CompanyId])
GO
ALTER TABLE [dbo].[PayrollDates] CHECK CONSTRAINT [FK_PayrollDates_Company]
GO
ALTER TABLE [dbo].[ProjectMaster]  WITH CHECK ADD  CONSTRAINT [FK_ProjectMaster_Company] FOREIGN KEY([CompanyId])
REFERENCES [dbo].[Company] ([CompanyId])
GO
ALTER TABLE [dbo].[ProjectMaster] CHECK CONSTRAINT [FK_ProjectMaster_Company]
GO
ALTER TABLE [dbo].[Salaryadvance]  WITH CHECK ADD  CONSTRAINT [FK_Salaryadvance_Salaryadvance] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [dbo].[Salaryadvance] CHECK CONSTRAINT [FK_Salaryadvance_Salaryadvance]
GO
ALTER TABLE [LOGIN].[LoginDetails]  WITH CHECK ADD  CONSTRAINT [FK_LoginDetails_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [LOGIN].[LoginDetails] CHECK CONSTRAINT [FK_LoginDetails_Employee]
GO
ALTER TABLE [LOGIN].[LoginDetails]  WITH CHECK ADD  CONSTRAINT [FK_LoginDetails_RoleType] FOREIGN KEY([RoleTypeId])
REFERENCES [LOGIN].[RoleType] ([RoleTypeId])
GO
ALTER TABLE [LOGIN].[LoginDetails] CHECK CONSTRAINT [FK_LoginDetails_RoleType]
GO
ALTER TABLE [PAY].[DeductionsMaxLimit]  WITH CHECK ADD  CONSTRAINT [FK_DeductionsMaxLimit_ComponentGroups] FOREIGN KEY([GroupId])
REFERENCES [PAY].[ComponentGroups] ([GroupId])
GO
ALTER TABLE [PAY].[DeductionsMaxLimit] CHECK CONSTRAINT [FK_DeductionsMaxLimit_ComponentGroups]
GO
ALTER TABLE [PAY].[DeductionsMaxLimit]  WITH CHECK ADD  CONSTRAINT [FK_DeductionsMaxLimit_ITDeductionForms] FOREIGN KEY([ITDFormID])
REFERENCES [PAY].[ITDeductionForms] ([ITDFormId])
GO
ALTER TABLE [PAY].[DeductionsMaxLimit] CHECK CONSTRAINT [FK_DeductionsMaxLimit_ITDeductionForms]
GO
ALTER TABLE [PAY].[EmpLOP]  WITH CHECK ADD  CONSTRAINT [FK_EmpLOP_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [PAY].[EmpLOP] CHECK CONSTRAINT [FK_EmpLOP_Employee]
GO
ALTER TABLE [PAY].[EmployeeComponents]  WITH CHECK ADD  CONSTRAINT [FK_EmployeeComponents_ComponentGroups] FOREIGN KEY([GroupId])
REFERENCES [PAY].[ComponentGroups] ([GroupId])
GO
ALTER TABLE [PAY].[EmployeeComponents] CHECK CONSTRAINT [FK_EmployeeComponents_ComponentGroups]
GO
ALTER TABLE [PAY].[Excemptions]  WITH CHECK ADD  CONSTRAINT [FK_Excemptions_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [PAY].[Excemptions] CHECK CONSTRAINT [FK_Excemptions_Employee]
GO
ALTER TABLE [PAY].[Excemptions]  WITH CHECK ADD  CONSTRAINT [FK_Excemptions_ExcemptionItems] FOREIGN KEY([ExcemptionItemId])
REFERENCES [PAY].[ExcemptionItems] ([ExcemptionItemId])
GO
ALTER TABLE [PAY].[Excemptions] CHECK CONSTRAINT [FK_Excemptions_ExcemptionItems]
GO
ALTER TABLE [PAY].[ITDeclarationSettings]  WITH CHECK ADD  CONSTRAINT [FK_ITDeclarationSettings_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [PAY].[ITDeclarationSettings] CHECK CONSTRAINT [FK_ITDeclarationSettings_Employee]
GO
ALTER TABLE [PAY].[ITDeductionForms]  WITH CHECK ADD  CONSTRAINT [FK_ITDeductionForms_ITDeductionForms] FOREIGN KEY([GroupId])
REFERENCES [PAY].[ComponentGroups] ([GroupId])
GO
ALTER TABLE [PAY].[ITDeductionForms] CHECK CONSTRAINT [FK_ITDeductionForms_ITDeductionForms]
GO
ALTER TABLE [PAY].[ITDeductions]  WITH CHECK ADD  CONSTRAINT [FK_ITDeductions_ComponentGroups] FOREIGN KEY([GroupId])
REFERENCES [PAY].[ComponentGroups] ([GroupId])
GO
ALTER TABLE [PAY].[ITDeductions] CHECK CONSTRAINT [FK_ITDeductions_ComponentGroups]
GO
ALTER TABLE [PAY].[ITDeductions]  WITH CHECK ADD  CONSTRAINT [FK_ITDeductions_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [PAY].[ITDeductions] CHECK CONSTRAINT [FK_ITDeductions_Employee]
GO
ALTER TABLE [PAY].[ITDeductions]  WITH CHECK ADD  CONSTRAINT [FK_ITDeductions_ITDeductionForms] FOREIGN KEY([ITDFormId])
REFERENCES [PAY].[ITDeductionForms] ([ITDFormId])
GO
ALTER TABLE [PAY].[ITDeductions] CHECK CONSTRAINT [FK_ITDeductions_ITDeductionForms]
GO
ALTER TABLE [PAY].[ITProof]  WITH CHECK ADD  CONSTRAINT [FK_ITProof_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [PAY].[ITProof] CHECK CONSTRAINT [FK_ITProof_Employee]
GO
ALTER TABLE [PAY].[ITSlabs]  WITH CHECK ADD  CONSTRAINT [FK_ITSlabs_ComponentGroups] FOREIGN KEY([GroupId])
REFERENCES [PAY].[ComponentGroups] ([GroupId])
GO
ALTER TABLE [PAY].[ITSlabs] CHECK CONSTRAINT [FK_ITSlabs_ComponentGroups]
GO
ALTER TABLE [PAY].[ITStatement]  WITH CHECK ADD  CONSTRAINT [FK_ITStatement_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [PAY].[ITStatement] CHECK CONSTRAINT [FK_ITStatement_Employee]
GO
ALTER TABLE [PAY].[ITStatement]  WITH CHECK ADD  CONSTRAINT [FK_ITStatement_ITStatementComponents] FOREIGN KEY([ITStatementComponentId])
REFERENCES [PAY].[ITStatementComponents] ([ITSatementComponentId])
GO
ALTER TABLE [PAY].[ITStatement] CHECK CONSTRAINT [FK_ITStatement_ITStatementComponents]
GO
ALTER TABLE [PAY].[ITStatementComponents]  WITH CHECK ADD  CONSTRAINT [FK_ITStatementComponents_ComponentGroups] FOREIGN KEY([GroupId])
REFERENCES [PAY].[ComponentGroups] ([GroupId])
GO
ALTER TABLE [PAY].[ITStatementComponents] CHECK CONSTRAINT [FK_ITStatementComponents_ComponentGroups]
GO
ALTER TABLE [PAY].[MasterCTCSplitups]  WITH CHECK ADD  CONSTRAINT [FK_MasterCTCSplitups_Company] FOREIGN KEY([CompanyId])
REFERENCES [dbo].[Company] ([CompanyId])
GO
ALTER TABLE [PAY].[MasterCTCSplitups] CHECK CONSTRAINT [FK_MasterCTCSplitups_Company]
GO
ALTER TABLE [PAY].[OtherIncome]  WITH CHECK ADD  CONSTRAINT [FK_OtherIncome_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [PAY].[OtherIncome] CHECK CONSTRAINT [FK_OtherIncome_Employee]
GO
ALTER TABLE [PAY].[OtherSalaryComponents]  WITH CHECK ADD  CONSTRAINT [FK_OtherSalaryComponents_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [PAY].[OtherSalaryComponents] CHECK CONSTRAINT [FK_OtherSalaryComponents_Employee]
GO
ALTER TABLE [PAY].[OtherSalaryComponents]  WITH CHECK ADD  CONSTRAINT [FK_OtherSalaryComponents_SalaryComponents] FOREIGN KEY([SalaryComponentId])
REFERENCES [PAY].[SalaryComponents] ([SalaryComponentId])
GO
ALTER TABLE [PAY].[OtherSalaryComponents] CHECK CONSTRAINT [FK_OtherSalaryComponents_SalaryComponents]
GO
ALTER TABLE [PAY].[PayError]  WITH CHECK ADD  CONSTRAINT [FK_PayError_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [PAY].[PayError] CHECK CONSTRAINT [FK_PayError_Employee]
GO
ALTER TABLE [PAY].[PaySettings]  WITH CHECK ADD  CONSTRAINT [FK_PaySettings_Company] FOREIGN KEY([CompanyId])
REFERENCES [dbo].[Company] ([CompanyId])
GO
ALTER TABLE [PAY].[PaySettings] CHECK CONSTRAINT [FK_PaySettings_Company]
GO
ALTER TABLE [PAY].[PaySlipComponents]  WITH CHECK ADD  CONSTRAINT [FK_PaySlip_ComponentGroups] FOREIGN KEY([GroupId])
REFERENCES [PAY].[ComponentGroups] ([GroupId])
GO
ALTER TABLE [PAY].[PaySlipComponents] CHECK CONSTRAINT [FK_PaySlip_ComponentGroups]
GO
ALTER TABLE [PAY].[PaySlipComponents]  WITH CHECK ADD  CONSTRAINT [FK_PaySlip_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [PAY].[PaySlipComponents] CHECK CONSTRAINT [FK_PaySlip_Employee]
GO
ALTER TABLE [PAY].[PaySlipComponents]  WITH CHECK ADD  CONSTRAINT [FK_PaySlip_SalaryComponents] FOREIGN KEY([SalaryComponentId])
REFERENCES [PAY].[SalaryComponents] ([SalaryComponentId])
GO
ALTER TABLE [PAY].[PaySlipComponents] CHECK CONSTRAINT [FK_PaySlip_SalaryComponents]
GO
ALTER TABLE [PAY].[PaySlipEmpComponents]  WITH CHECK ADD  CONSTRAINT [FK_PaySlipEmpComponents_ComponentGroups] FOREIGN KEY([GroupId])
REFERENCES [PAY].[ComponentGroups] ([GroupId])
GO
ALTER TABLE [PAY].[PaySlipEmpComponents] CHECK CONSTRAINT [FK_PaySlipEmpComponents_ComponentGroups]
GO
ALTER TABLE [PAY].[PaySlipEmpComponents]  WITH CHECK ADD  CONSTRAINT [FK_PaySlipEmpComponents_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [PAY].[PaySlipEmpComponents] CHECK CONSTRAINT [FK_PaySlipEmpComponents_Employee]
GO
ALTER TABLE [PAY].[PaySlipEmpComponents]  WITH CHECK ADD  CONSTRAINT [FK_PaySlipEmpComponents_EmployeeComponents] FOREIGN KEY([EmployeeComponentId])
REFERENCES [PAY].[EmployeeComponents] ([EmployeeComponentId])
GO
ALTER TABLE [PAY].[PaySlipEmpComponents] CHECK CONSTRAINT [FK_PaySlipEmpComponents_EmployeeComponents]
GO
ALTER TABLE [PAY].[PaySlips]  WITH CHECK ADD  CONSTRAINT [FK_PaySlips_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [PAY].[PaySlips] CHECK CONSTRAINT [FK_PaySlips_Employee]
GO
ALTER TABLE [PAY].[PFContributionSettings]  WITH CHECK ADD  CONSTRAINT [FK_PFContributionSettings_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [PAY].[PFContributionSettings] CHECK CONSTRAINT [FK_PFContributionSettings_Employee]
GO
ALTER TABLE [PAY].[PreEmpSalary]  WITH CHECK ADD  CONSTRAINT [FK_PreEmpSalary_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [PAY].[PreEmpSalary] CHECK CONSTRAINT [FK_PreEmpSalary_Employee]
GO
ALTER TABLE [PAY].[SalaryComponents]  WITH CHECK ADD  CONSTRAINT [FK_SalaryComponents_ComponentGroups] FOREIGN KEY([GroupId])
REFERENCES [PAY].[ComponentGroups] ([GroupId])
GO
ALTER TABLE [PAY].[SalaryComponents] CHECK CONSTRAINT [FK_SalaryComponents_ComponentGroups]
GO
ALTER TABLE [PAY].[SalaryDeductions]  WITH CHECK ADD  CONSTRAINT [FK_SalaryDeductions_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [PAY].[SalaryDeductions] CHECK CONSTRAINT [FK_SalaryDeductions_Employee]
GO
ALTER TABLE [PAY].[SalaryDeductions]  WITH CHECK ADD  CONSTRAINT [FK_SalaryDeductions_SalaryComponents] FOREIGN KEY([SalaryComponentId])
REFERENCES [PAY].[SalaryComponents] ([SalaryComponentId])
GO
ALTER TABLE [PAY].[SalaryDeductions] CHECK CONSTRAINT [FK_SalaryDeductions_SalaryComponents]
GO
ALTER TABLE [PAY].[SalaryMaster]  WITH CHECK ADD  CONSTRAINT [FK_SalaryMaster_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [PAY].[SalaryMaster] CHECK CONSTRAINT [FK_SalaryMaster_Employee]
GO
ALTER TABLE [PAY].[SalaryMaster]  WITH CHECK ADD  CONSTRAINT [FK_SalaryMaster_SalaryComponents] FOREIGN KEY([SalaryComponentId])
REFERENCES [PAY].[SalaryComponents] ([SalaryComponentId])
GO
ALTER TABLE [PAY].[SalaryMaster] CHECK CONSTRAINT [FK_SalaryMaster_SalaryComponents]
GO
ALTER TABLE [PAY].[SalaryMasterMonthly]  WITH CHECK ADD  CONSTRAINT [FK_SalaryMasterMonthly_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [PAY].[SalaryMasterMonthly] CHECK CONSTRAINT [FK_SalaryMasterMonthly_Employee]
GO
ALTER TABLE [PAY].[SalaryMasterMonthly]  WITH CHECK ADD  CONSTRAINT [FK_SalaryMasterMonthly_SalaryComponents] FOREIGN KEY([SalaryComponentId])
REFERENCES [PAY].[SalaryComponents] ([SalaryComponentId])
GO
ALTER TABLE [PAY].[SalaryMasterMonthly] CHECK CONSTRAINT [FK_SalaryMasterMonthly_SalaryComponents]
GO
ALTER TABLE [PAY].[TaxHistory]  WITH CHECK ADD  CONSTRAINT [FK_TaxHistory_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [PAY].[TaxHistory] CHECK CONSTRAINT [FK_TaxHistory_Employee]
GO
ALTER TABLE [SUPPORT].[TicketHandlers]  WITH CHECK ADD  CONSTRAINT [FK_TicketHandlers_Departments] FOREIGN KEY([DepartmentId])
REFERENCES [dbo].[Departments] ([DepartmentId])
GO
ALTER TABLE [SUPPORT].[TicketHandlers] CHECK CONSTRAINT [FK_TicketHandlers_Departments]
GO
ALTER TABLE [SUPPORT].[TicketHandlers]  WITH CHECK ADD  CONSTRAINT [FK_TicketHandlers_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [SUPPORT].[TicketHandlers] CHECK CONSTRAINT [FK_TicketHandlers_Employee]
GO
ALTER TABLE [SUPPORT].[Tickets]  WITH CHECK ADD  CONSTRAINT [FK_Tickets_Company] FOREIGN KEY([CompanyId])
REFERENCES [dbo].[Company] ([CompanyId])
GO
ALTER TABLE [SUPPORT].[Tickets] CHECK CONSTRAINT [FK_Tickets_Company]
GO
ALTER TABLE [SUPPORT].[Tickets]  WITH CHECK ADD  CONSTRAINT [FK_Tickets_Departments] FOREIGN KEY([DepartmentId])
REFERENCES [dbo].[Departments] ([DepartmentId])
GO
ALTER TABLE [SUPPORT].[Tickets] CHECK CONSTRAINT [FK_Tickets_Departments]
GO
ALTER TABLE [SUPPORT].[Tickets]  WITH CHECK ADD  CONSTRAINT [FK_Tickets_Employee] FOREIGN KEY([EmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [SUPPORT].[Tickets] CHECK CONSTRAINT [FK_Tickets_Employee]
GO
ALTER TABLE [SUPPORT].[Tickets]  WITH CHECK ADD  CONSTRAINT [FK_Tickets_Employee1] FOREIGN KEY([RepliedEmpId])
REFERENCES [dbo].[Employee] ([EmpId])
GO
ALTER TABLE [SUPPORT].[Tickets] CHECK CONSTRAINT [FK_Tickets_Employee1]
GO
/****** Object:  StoredProcedure [dbo].[usp_DeletePayRollForMonth]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO



-- =============================================
-- Author:		<Author,,Name>
-- Create date: <Create Date,,>
-- Description:	<Description,,>
-- =============================================
CREATE PROCEDURE [dbo].[usp_DeletePayRollForMonth]
@EmpId INT,
@MonthYear NVARCHAR(4000)
AS
BEGIN
	BEGIN TRY
	DELETE FROM PAY.OtherSalaryComponents WHERE EmpId=@EmpId AND MonthYear LIKE '%'+ @MonthYear+'%'
	DELETE FROM PAY.SalaryDeductions WHERE EmpId=@EmpId AND MonthYear LIKE '%'+ @MonthYear+'%'
	 DELETE FROM PAY.PaySlipComponents WHERE EmpId=@EmpId AND MonthYear LIKE '%'+ @MonthYear+'%'
	 DELETE FROM PAY.PaySlips WHERE EmpId=@EmpId AND MonthYear LIKE '%'+ @MonthYear+'%'
	 DELETE FROM PAY.TaxHistory WHERE EmpId=@EmpId AND MonthYear LIKE '%'+ @MonthYear+'%'
	END  TRY
	BEGIN CATCH
	DECLARE @ERRORMESSAGE AS NVARCHAR(4000),
			@ERRORSEVERITY AS INT,
			@ERRORSTATE AS INT,
			@ERRORNUMBER AS INT;
		SELECT @ERRORMESSAGE=ERROR_MESSAGE(),
			@ERRORSEVERITY=ERROR_SEVERITY(),
			@ERRORSTATE=ERROR_STATE(),
			@ERRORNUMBER=ERROR_NUMBER();
		RAISERROR( @ERRORMESSAGE,@ERRORSEVERITY,@ERRORSTATE);
	END CATCH
END



GO
/****** Object:  StoredProcedure [dbo].[usp_GetCompanies]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO


-- =============================================
-- Author:		<Author,,Name>
-- Create date: <Create Date,,>
-- Description:	<Description,,>
-- =============================================
CREATE PROCEDURE [dbo].[usp_GetCompanies]
@SearchTerm varchar(100)='',
@PageIndex int=1,
@PageSize int=10,
@SearchColumn VARCHAR(50),
@RecordCount int output,
@CompanyId int
AS
BEGIN
	BEGIN TRY
	set FMTONLY OFF
	select x.*,ROW_NUMBER() OVER ( ORDER BY [CompanyName] ASC) AS RowNumber 
	INTO #temp FROM (
	select c.CompanyId,c.CompanyName,c.IsActive,cs.EmpIdPrefix,cs.FaxNumber,cs.ImageName,cs.PhoneNumber,cs.Email,cs.Website,cs.Address
	from Company  AS c
	INNER JOIN CompanySettings AS cs ON c.CompanyId=cs.CompanyId
	)x
	WHERE
	CASE  @SearchColumn 
	WHEN 'CompanyName' THEN [CompanyName]
	WHEN 'PhoneNumber' THEN [PhoneNumber]
	WHEN 'Website' THEN [Website]

	END
    LIKE '%'+ @SearchTerm + '%' OR @SearchTerm=''

	select @RecordCount=COUNT(*) from #temp

	select * from #temp WHERE RowNumber BETWEEN (@PageIndex-1)*@PageSize+1
	AND (((@PageIndex-1)*@PageSize+1)+@PageSize)-1

	Drop Table #temp
	END  TRY
	BEGIN CATCH
	DECLARE @ERRORMESSAGE AS NVARCHAR(4000),
			@ERRORSEVERITY AS INT,
			@ERRORSTATE AS INT,
			@ERRORNUMBER AS INT;
		SELECT @ERRORMESSAGE=ERROR_MESSAGE(),
			@ERRORSEVERITY=ERROR_SEVERITY(),
			@ERRORSTATE=ERROR_STATE(),
			@ERRORNUMBER=ERROR_NUMBER();
		RAISERROR( @ERRORMESSAGE,@ERRORSEVERITY,@ERRORSTATE);
	END CATCH
END


GO
/****** Object:  StoredProcedure [dbo].[usp_GetEmployees]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

-- Batch submitted through debugger: SQLQuery3.sql|7|0|C:\Users\Acube\AppData\Local\Temp\~vsE674.sql


CREATE PROCEDURE [dbo].[usp_GetEmployees]
@SearchTerm varchar(100)='',
@PageIndex int=1,
@PageSize int=10,
@SearchColumn VARCHAR(50),
@RecordCount int output,
@CompanyId int
AS
BEGIN
	BEGIN TRY
	set FMTONLY OFF
	select x.*,ROW_NUMBER() OVER ( ORDER BY [EmpId] ASC) AS RowNumber 
	INTO #temp FROM (
	select re.Email,re.EmpId,re.Name,re.Mobile,epd.EmployeeCode,epd.RelievedDate,epd.DateOfJoining,es.EmpStatus
	from Employee  AS re
	INNER JOIN EmpProfessionalDetails AS epd ON re.EmpId=epd.EmpId
	INNER JOIN EmployeeStatus AS es ON epd.StatusId=es.StatusId where re.CompanyId=@CompanyId
	)x
	WHERE
	CASE  @SearchColumn 
	WHEN 'Name' THEN [Name]
	WHEN 'Code' THEN [EmployeeCode]
	WHEN 'DOJ' THEN [DateOfJoining]
	WHEN 'Status' THEN [EmpStatus]
	WHEN 'Mobile' THEN [Mobile]
	WHEN 'email' THEN [Email]
	END
    LIKE '%'+ @SearchTerm + '%' OR @SearchTerm=''

	select @RecordCount=COUNT(*) from #temp

	select * from #temp WHERE RowNumber BETWEEN (@PageIndex-1)*@PageSize+1
	AND (((@PageIndex-1)*@PageSize+1)+@PageSize)-1

	Drop Table #temp
	END  TRY
	BEGIN CATCH
	DECLARE @ERRORMESSAGE AS NVARCHAR(4000),
			@ERRORSEVERITY AS INT,
			@ERRORSTATE AS INT,
			@ERRORNUMBER AS INT;
		SELECT @ERRORMESSAGE=ERROR_MESSAGE(),
			@ERRORSEVERITY=ERROR_SEVERITY(),
			@ERRORSTATE=ERROR_STATE(),
			@ERRORNUMBER=ERROR_NUMBER();
		RAISERROR( @ERRORMESSAGE,@ERRORSEVERITY,@ERRORSTATE);
	END CATCH
END





GO
/****** Object:  StoredProcedure [dbo].[usp_GetUsers]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO


-- =============================================
-- Author:		<Author,,Name>
-- Create date: <Create Date,,>
-- Description:	<Description,,>
-- =============================================
CREATE PROCEDURE [dbo].[usp_GetUsers]
@SearchTerm varchar(100)='',
@PageIndex int=1,
@PageSize int=10,
@SearchColumn VARCHAR(50),
@RecordCount int output
AS
BEGIN
	BEGIN TRY
	set FMTONLY OFF
	select x.*,ROW_NUMBER() OVER ( ORDER BY [Name] ASC) AS RowNumber 
	INTO #temp FROM (
	select c.CompanyName,e.Name,e.EmpId,epd.EmployeeCode,l.IsActive
	from Company  AS c
	INNER JOIN Employee AS e ON c.CompanyId=e.CompanyId
	INNER JOIN EmpProfessionalDetails AS epd ON epd.EmpId=e.EmpId
	INNER JOIN LOGIN.LoginDetails AS l ON l.EmpId=e.EmpId where l.RoleTypeId=2
	)x
	WHERE
	CASE  @SearchColumn 
	WHEN 'CompanyName' THEN [CompanyName]
	WHEN 'Name' THEN [Name]
	WHEN 'EmployeeCode' THEN [EmployeeCode]

	END
    LIKE '%'+ @SearchTerm + '%' OR @SearchTerm=''

	select @RecordCount=COUNT(*) from #temp

	select * from #temp WHERE RowNumber BETWEEN (@PageIndex-1)*@PageSize+1
	AND (((@PageIndex-1)*@PageSize+1)+@PageSize)-1

	Drop Table #temp
	END  TRY
	BEGIN CATCH
	DECLARE @ERRORMESSAGE AS NVARCHAR(4000),
			@ERRORSEVERITY AS INT,
			@ERRORSTATE AS INT,
			@ERRORNUMBER AS INT;
		SELECT @ERRORMESSAGE=ERROR_MESSAGE(),
			@ERRORSEVERITY=ERROR_SEVERITY(),
			@ERRORSTATE=ERROR_STATE(),
			@ERRORNUMBER=ERROR_NUMBER();
		RAISERROR( @ERRORMESSAGE,@ERRORSEVERITY,@ERRORSTATE);
	END CATCH
END


GO
/****** Object:  StoredProcedure [dbo].[usp_ITDYTD]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE PROCEDURE [dbo].[usp_ITDYTD]
@AssesmentEndMonthYear varchar(50)
AS
BEGIN
	BEGIN TRY
		Select t1.EmployeeCode, t1.Name, t1.TOT80C,t2.[20] as InterestOnHousingLoan,[13] as [80CC], [14] as [80D],[15] as [80DD],[16] as [80DDB],[17] as [80E],
	[18]*2 as [80G],t1.HRPaid,t1.EmpId,t1.CompanyId
	from (
	Select * from(
	  Select emp.EmpId, emp.Name,ITD.GroupId, SUM(ITD.Amount) as TOT80C,EX.ExcemptionItemId,EX.Amount as HRPaid,epd.EmployeeCode,emp.CompanyId
		from Employee as emp
		JOIN EmpProfessionalDetails as epd ON epd.EmpId =emp.EmpId
		LEFT JOIN PAY.ITDeductions as ITD ON ITD.EmpId=emp.EmpId AND ITD.GroupId=4 and ITD.AssesmentEndMonthYear=@AssesmentEndMonthYear
		LEFT JOIN PAY.Excemptions as EX on EX.EmpId=emp.EmpId AND EX.ExcemptionItemId=5 and EX.AssesmentEndMonthYear=@AssesmentEndMonthYear
		where ITD.Flag=1
		GROUP BY emp.Name,GroupId,ExcemptionItemId,EX.Amount,emp.EmpId  ,EmployeeCode,CompanyId
		) a) t1
	Inner JOIN (
	select * from (
		Select emp.Name,ITD.ITDFormId,ITD.GroupId,ITD.Amount
		from Employee as emp
		LEFT JOIN PAY.ITDeductions as ITD ON ITD.EmpId=emp.EmpId AND ITD.GroupId!=4 and ITD.AssesmentEndMonthYear=@AssesmentEndMonthYear
	) x
	PIVOT(
	MAX(Amount) for ITDFormId
	IN([20],[13],[14],[15],[16],[17],[18])
	)pvt
	 ) 	t2 ON t1.Name=t2.Name ORDER BY t1.EmployeeCode
	END  TRY
	BEGIN CATCH
	DECLARE @ERRORMESSAGE AS NVARCHAR(4000),
			@ERRORSEVERITY AS INT,
			@ERRORSTATE AS INT,
			@ERRORNUMBER AS INT;
		SELECT @ERRORMESSAGE=ERROR_MESSAGE(),
			@ERRORSEVERITY=ERROR_SEVERITY(),
			@ERRORSTATE=ERROR_STATE(),
			@ERRORNUMBER=ERROR_NUMBER();
		RAISERROR( @ERRORMESSAGE,@ERRORSEVERITY,@ERRORSTATE);
	END CATCH
END



GO
/****** Object:  StoredProcedure [dbo].[usp_LatestMonthlySalary]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO



CREATE PROCEDURE [dbo].[usp_LatestMonthlySalary]
AS
BEGIN
	BEGIN TRY
select EmpId, [1] as Basic,[2] as HRA,[3] as Conveyance ,[5] as Medical,[6] as SpecialAllowance,[8] as MonthlyCTC,MonthYear,
Name,EmployeeCode,CompanyId
from(
 select sm.EmpId, sm.SalaryComponentId,sm.Amount,sm.MonthYear,emp.Name,epd.EmployeeCode,sm.Flag,s.Amount as MCTC,s.SalaryComponentId as sci,emp.CompanyId
 from PAY.SalaryMasterMonthly as sm
JOIN Employee as emp ON emp.EmpId=sm.EmpId 
JOIN EmpProfessionalDetails as epd ON epd.EmpId=sm.EmpId
JOIN PAY.SalaryMaster as s ON sm.EmpId=s.EmpId
WHERE sm.Flag=1 AND s.Flag=1 AND s.SalaryComponentId=8 
)x
PIVOT(
MAX([Amount]) for SalaryComponentId
IN ([1],[2],[3],[5],[6])
)p
PIVOT(
MAX(MCTC) for sci
IN ([8])
)pvt
	END  TRY
	BEGIN CATCH
	DECLARE @ERRORMESSAGE AS NVARCHAR(4000),
			@ERRORSEVERITY AS INT,
			@ERRORSTATE AS INT,
			@ERRORNUMBER AS INT;
		SELECT @ERRORMESSAGE=ERROR_MESSAGE(),
			@ERRORSEVERITY=ERROR_SEVERITY(),
			@ERRORSTATE=ERROR_STATE(),
			@ERRORNUMBER=ERROR_NUMBER();
		RAISERROR( @ERRORMESSAGE,@ERRORSEVERITY,@ERRORSTATE);
	END CATCH
END






GO
/****** Object:  StoredProcedure [dbo].[usp_PayOverview]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE PROCEDURE [dbo].[usp_PayOverview]
(
@month int,
@year int,
@CompanyId int
)
AS
BEGIN
 BEGIN TRY
select 'Gross'Description, sum(pc.Amount) as  Amount
from Pay.PaySlipComponents  pc WITH (NOLOCK)
inner join [PAY].[SalaryComponents] sc WITH (NOLOCK) on pc.SalaryComponentId = sc.SalaryComponentId
inner join dbo.employee e WITH (NOLOCK) on e.EmpId = pc.EmpId
inner join [LOGIN].[LoginDetails] l WITH (NOLOCK) on l.EmpId = e.EmpId
where month(pc.MonthYear) = @month and year(pc.MonthYear) = @year and e.CompanyId=@CompanyId and pc.SalaryComponentId = 24 
Union
select 'Duduction'Description, sum(pc.Amount) as Amount
from Pay.PaySlipComponents  pc WITH (NOLOCK)
inner join [PAY].[SalaryComponents] sc WITH (NOLOCK) on pc.SalaryComponentId = sc.SalaryComponentId
inner join dbo.employee e WITH (NOLOCK) on e.EmpId = pc.EmpId
inner join [LOGIN].[LoginDetails] l WITH (NOLOCK) on l.EmpId = e.EmpId
where month(pc.MonthYear) = @month and year(pc.MonthYear) = @year and e.CompanyId=@CompanyId and pc.SalaryComponentId = 25 
Union
select 'NetPay'Description, sum(NetPay) as Amount
from [PAY].[PaySlips] pc WITH (NOLOCK)
inner join dbo.employee e WITH (NOLOCK) on e.EmpId = pc.EmpId
inner join [LOGIN].[LoginDetails] l WITH (NOLOCK) on l.EmpId = e.EmpId
where month(MonthYear) = @month and year(MonthYear) = @year and e.CompanyId=@CompanyId
Union
select 'EmpCount'Description, count(NetPay) as  Amount
from [PAY].[PaySlips] pc WITH (NOLOCK)
inner join dbo.employee e WITH (NOLOCK) on e.EmpId = pc.EmpId
inner join [LOGIN].[LoginDetails] l WITH (NOLOCK) on l.EmpId = e.EmpId
where month(MonthYear) = @month and year(MonthYear) = @year and e.CompanyId=@CompanyId
END  TRY
 BEGIN CATCH
 DECLARE @ERRORMESSAGE AS NVARCHAR(4000),
   @ERRORSEVERITY AS INT,
   @ERRORSTATE AS INT,
   @ERRORNUMBER AS INT;
  SELECT @ERRORMESSAGE=ERROR_MESSAGE(),
   @ERRORSEVERITY=ERROR_SEVERITY(),
   @ERRORSTATE=ERROR_STATE(),
   @ERRORNUMBER=ERROR_NUMBER();
  RAISERROR( @ERRORMESSAGE,@ERRORSEVERITY,@ERRORSTATE);
 END CATCH
END



--exec [dbo].[usp_PayOverview] 6,2015,1
GO
/****** Object:  StoredProcedure [dbo].[usp_SalaryExport]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO




CREATE PROCEDURE [dbo].[usp_SalaryExport]
@CompanyId int,
@Monthy varchar(50)

AS
BEGIN
	BEGIN TRY
select [EmpId],EmployeeCode,NetPay,[1] as Name, [7] as BankName ,CONVERT(varchar(12),[8]) as AccountNo, [9] as PAN ,[10] as IFSC , payMonth,empMonth,empAssEnd,payAssEnd,[13] as ProTax,
ProAssEnd,ProMonth,taxAssEnd,taxMonth, MonthlyTax,CompanyId
from
(
  select e.[EmpId], e.[EmployeeComponentId], e.[Value],comp.NetPay,ep.EmployeeCode,comp.MonthYear as payMonth,e.MonthYear as empMonth,
  e.AssesmentEndMonthYear as empAssEnd,comp.AssesmentEndMonthYear as payAssEnd, SD.Amount,SD.SalaryComponentId,SD.MonthYear as ProMonth,SD.AssesmentEndMonthYear as ProAssEnd,
  th.MonthlyTax,th.AssesmentEndMonthYear as taxAssEnd, th.MonthYear as taxMonth,em.CompanyId as CompanyId
  from PAY.PaySlipEmpComponents as e 
  JOIN PAY.PaySlips as comp ON comp.EmpId = e.EmpId 
  JOIN EmpProfessionalDetails as ep  ON ep.EmpId=e.EmpId 
  JOIN PAY.SalaryDeductions as SD ON SD.EmpId = e.EmpId 
  JOIN PAY.TaxHistory as th ON th.EmpId=e.EmpId
  JOIN dbo.Employee as em ON em.EmpId=e.EmpId WHERE SD.SalaryComponentId=13 and CompanyId=@CompanyId and (e.MonthYear LIKE '%'+@Monthy+'%') and comp.MonthYear LIKE '%'+@Monthy+'%' and SD.MonthYear LIKE '%'+@Monthy+'%' and th.MonthYear LIKE '%'+@Monthy+'%'
) x
pivot
(
  max([Value])
  for [EmployeeComponentId] in([1],[7],[8],[9],[10])
)p 
pivot
(
	max([Amount])
	for [SalaryComponentId] in([13])
)q 
	END  TRY
	BEGIN CATCH
	DECLARE @ERRORMESSAGE AS NVARCHAR(4000),
			@ERRORSEVERITY AS INT,
			@ERRORSTATE AS INT,
			@ERRORNUMBER AS INT;
		SELECT @ERRORMESSAGE=ERROR_MESSAGE(),
			@ERRORSEVERITY=ERROR_SEVERITY(),
			@ERRORSTATE=ERROR_STATE(),
			@ERRORNUMBER=ERROR_NUMBER();
		RAISERROR( @ERRORMESSAGE,@ERRORSEVERITY,@ERRORSTATE);
	END CATCH
END







GO
/****** Object:  StoredProcedure [dbo].[usp_SalaryRegister]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

-- ============================================================
-- Optimised: usp_SalaryRegister
-- Changes vs original:
--  1. Date range replaces month()/year() — enables index seeks
--  2. Correlated subqueries (×3 per row) replaced with a single
--     CTE lookup (EmpComponents) computed once per employee
--  3. Employee+Login join centralised in EmpBase CTE — not
--     repeated in every UNION branch
--  4. UNION → UNION ALL (data is from distinct tables;
--     dedup sort is unnecessary overhead)
--  5. Duplicate 4th/5th UNION branch removed (were identical)
--  6. CATCH block simplified with inline assignment
--  7. ROUND(Amount, 0) applied on all branches — fixes the ₹0.04
--     PF drift caused by annual salary ÷ 12 truncation.
--     ROUND(x, 2) was ineffective because 12,999.96 IS already at
--     2 decimal places — the stored value itself needs rounding to 0.
--     e.g. ₹13,00,000 ÷ 12 = 108,333.33 stored as 108,333
--          PF: 108,333 × 12% = 12,999.96 → ROUND(,0) → 13,000
-- ============================================================

CREATE PROCEDURE [dbo].[usp_SalaryRegister]
(
    @month     INT,
    @year      INT,
    @CompanyId INT
)
AS
BEGIN
    BEGIN TRY

        -- ── 1. Sargable date range ──────────────────────────────────────────
        -- month(col)=@month is non-sargable (full scan).
        -- A range predicate on the column lets SQL use an index seek.
        DECLARE @StartDate DATE = DATEFROMPARTS(@year, @month, 1);
        DECLARE @EndDate   DATE = DATEADD(MONTH, 1, @StartDate);

        -- ── 2. CTE: latest PAN / AccountNo / BankName per employee ─────────
        -- Original had 3 correlated subqueries per output row.
        -- This CTE runs once and is joined in each branch instead.
        ;WITH RankedComponents AS
        (
            SELECT
                EmpId,
                EmployeeComponentId,
                [Value],
                ROW_NUMBER() OVER (
                    PARTITION BY EmpId, EmployeeComponentId
                    ORDER BY PaySlipEmpComponentId DESC
                ) AS rn
            FROM [PAY].[PaySlipEmpComponents] WITH (NOLOCK)
            WHERE status = 1
              AND EmployeeComponentId IN (7, 8, 9)
        ),
        EmpComponents AS
        (
            SELECT
                EmpId,
                MAX(CASE WHEN EmployeeComponentId = 9 THEN [Value] END) AS PAN,
                MAX(CASE WHEN EmployeeComponentId = 8 THEN [Value] END) AS AccountNo,
                MAX(CASE WHEN EmployeeComponentId = 7 THEN [Value] END) AS BankName
            FROM RankedComponents
            WHERE rn = 1
            GROUP BY EmpId
        ),
        -- ── 3. CTE: employees for this company (avoid repeating join) ───────
        EmpBase AS
        (
            SELECT
                e.EmpId,
                e.Name,
                l.UserName
            FROM dbo.employee e WITH (NOLOCK)
            INNER JOIN [LOGIN].[LoginDetails] l WITH (NOLOCK)
                ON l.EmpId = e.EmpId
            WHERE e.CompanyId = @CompanyId
        )

        -- ── Branch 1: Earnings (PaySlipComponents) ──────────────────────────
        SELECT
            eb.UserName              AS [EmpCode],
            eb.EmpId,
            eb.Name,
            sc.[Description],
            ROUND(pc.Amount, 0)      AS Amount,   -- fix truncation drift (e.g. 12999.96 → 13000.00)
            pc.MonthYear,
            ec.PAN,
            ec.AccountNo,
            ec.BankName
        FROM Pay.PaySlipComponents pc WITH (NOLOCK)
        INNER JOIN EmpBase eb
            ON eb.EmpId = pc.EmpId
        INNER JOIN [PAY].[SalaryComponents] sc WITH (NOLOCK)
            ON sc.SalaryComponentId = pc.SalaryComponentId
        LEFT  JOIN EmpComponents ec
            ON ec.EmpId = pc.EmpId
        WHERE pc.MonthYear >= @StartDate
          AND pc.MonthYear <  @EndDate

        UNION ALL

        -- ── Branch 2: Deductions (SalaryDeductions) ─────────────────────────
        SELECT
            eb.UserName              AS [EmpCode],
            eb.EmpId,
            eb.Name,
            sc.[Description],
            ROUND(pc.Amount, 0)      AS Amount,   -- fix truncation drift
            pc.MonthYear,
            ec.PAN,
            ec.AccountNo,
            ec.BankName
        FROM Pay.SalaryDeductions pc WITH (NOLOCK)
        INNER JOIN EmpBase eb
            ON eb.EmpId = pc.EmpId
        INNER JOIN [PAY].[SalaryComponents] sc WITH (NOLOCK)
            ON sc.SalaryComponentId = pc.SalaryComponentId
        LEFT  JOIN EmpComponents ec
            ON ec.EmpId = pc.EmpId
        WHERE pc.MonthYear >= @StartDate
          AND pc.MonthYear <  @EndDate

        UNION ALL

        -- ── Branch 3: Net Pay (PaySlips) ────────────────────────────────────
        SELECT
            eb.UserName              AS [EmpCode],
            eb.EmpId,
            eb.Name,
            'NetPay'                 AS [Description],
            ROUND(pc.NetPay, 0)      AS Amount,   -- fix truncation drift
            pc.MonthYear,
            ec.PAN,
            ec.AccountNo,
            ec.BankName
        FROM [PAY].[PaySlips] pc WITH (NOLOCK)
        INNER JOIN EmpBase eb
            ON eb.EmpId = pc.EmpId
        LEFT  JOIN EmpComponents ec
            ON ec.EmpId = pc.EmpId
        WHERE pc.MonthYear >= @StartDate
          AND pc.MonthYear <  @EndDate

        UNION ALL

        -- ── Branch 4: Other Salary Components (Flag = 1) ───────────────────
        -- NOTE: original had this branch duplicated (4th and 5th were identical).
        --       Duplicate removed.
        SELECT
            eb.UserName              AS [EmpCode],
            eb.EmpId,
            eb.Name,
            sc.[Description],
            ROUND(osc.Amount, 0)     AS Amount,   -- fix truncation drift
            osc.MonthYear,
            ec.PAN,
            ec.AccountNo,
            ec.BankName
        FROM [PAY].[PaySlips] pc WITH (NOLOCK)
        INNER JOIN EmpBase eb
            ON eb.EmpId = pc.EmpId
        INNER JOIN Pay.OtherSalaryComponents osc WITH (NOLOCK)
            ON osc.EmpId = eb.EmpId
        INNER JOIN [PAY].[SalaryComponents] sc WITH (NOLOCK)
            ON sc.SalaryComponentId = osc.SalaryComponentId
        LEFT  JOIN EmpComponents ec
            ON ec.EmpId = eb.EmpId
        WHERE osc.MonthYear >= @StartDate
          AND osc.MonthYear <  @EndDate
          AND pc.MonthYear  >= @StartDate
          AND pc.MonthYear  <  @EndDate
          AND pc.Flag = 1;

    END TRY
    BEGIN CATCH
        DECLARE
            @ErrMsg      NVARCHAR(4000) = ERROR_MESSAGE(),
            @ErrSeverity INT            = ERROR_SEVERITY(),
            @ErrState    INT            = ERROR_STATE();

        RAISERROR(@ErrMsg, @ErrSeverity, @ErrState);
    END CATCH
END
GO
/****** Object:  StoredProcedure [dbo].[uspDeleteCompany]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
create PROCEDURE [dbo].[uspDeleteCompany]
@CompanyId INT
AS
BEGIN
	BEGIN TRY

Delete dbo.Departments where CompanyId=@CompanyId
Delete dbo.EmpDesignation where CompanyId=@CompanyId
Delete dbo.EmpGrades where CompanyId=@CompanyId
Delete dbo.Homewidget where CompanyId=@CompanyId
Delete [PAY].[MasterCTCSplitups] where CompanyId=@CompanyId
Delete dbo.CompanySettings where CompanyId=@CompanyId
Delete dbo.Company where CompanyId=@CompanyId

END  TRY
	BEGIN CATCH
	DECLARE @ERRORMESSAGE AS NVARCHAR(4000),
			@ERRORSEVERITY AS INT,
			@ERRORSTATE AS INT,
			@ERRORNUMBER AS INT;
		SELECT @ERRORMESSAGE=ERROR_MESSAGE(),
			@ERRORSEVERITY=ERROR_SEVERITY(),
			@ERRORSTATE=ERROR_STATE(),
			@ERRORNUMBER=ERROR_NUMBER();
		RAISERROR( @ERRORMESSAGE,@ERRORSEVERITY,@ERRORSTATE);
	END CATCH
END
GO
/****** Object:  StoredProcedure [dbo].[uspDeleteEmployee]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO



-- =============================================
-- Author:		<Author,,Name>
-- Create date: <Create Date,,>
-- Description:	<Description,,>
-- =============================================
CREATE PROCEDURE [dbo].[uspDeleteEmployee]
@EmpId INT
AS
BEGIN
	BEGIN TRY
	 DELETE FROM AssetsForEmployee WHERE EmpId=@EmpId
	 DELETE FROM EmpBankAccounts WHERE EmpId=@EmpId
	 DELETE FROM EmpDocuments WHERE EmpId=@EmpId
	 DELETE FROM EmpEducationalDetials WHERE EmpId=@EmpId
	 DELETE FROM EmpExitDetails WHERE EmpId=@EmpId
	 DELETE FROM EmpFamilyDetails WHERE EmpId=@EmpId
	 DELETE FROM EmpPassports WHERE EmpId=@EmpId
	 DELETE FROM EmpPayRollDetails WHERE EmpId=@EmpId
	 DELETE FROM EmpPosHistoryDepartment WHERE EmpId=@EmpId
	 DELETE FROM EmpPosHistoryDesignation WHERE EmpId=@EmpId
	 DELETE FROM EmpPosHistoryGrade WHERE EmpId=@EmpId
	 DELETE FROM EmpPosHistoryLocation WHERE EmpId=@EmpId
	 DELETE FROM EmpPreviousCompany WHERE EmpId=@EmpId
	 DELETE FROM EmpProfessionalDetails WHERE EmpId=@EmpId
	 DELETE FROM EmpProfilePics WHERE EmpId=@EmpId
	  DELETE FROM EmpResignationDetails WHERE EmpId=@EmpId
	  DELETE FROM EmpVisas WHERE EmpId=@EmpId
	  DELETE FROM LOGIN.LoginDetails WHERE EmpId=@EmpId
	   DELETE FROM PAY.EmpLOP WHERE EmpId=@EmpId
	  DELETE FROM PAY.Excemptions WHERE EmpId=@EmpId
	  DELETE FROM PAY.ITDeductions WHERE EmpId=@EmpId
	  DELETE FROM PAY.ITStatement WHERE EmpId=@EmpId
	  DELETE FROM PAY.OtherIncome WHERE EmpId=@EmpId
	  DELETE FROM PAY.OtherSalaryComponents WHERE EmpId=@EmpId
	  DELETE FROM PAY.PaySlipComponents WHERE EmpId=@EmpId
	  DELETE FROM PAY.PaySlips WHERE EmpId=@EmpId
	  DELETE FROM PAY.PreEmpSalary WHERE EmpId=@EmpId
	  DELETE FROM PAY.SalaryDeductions WHERE EmpId=@EmpId
	  DELETE FROM PAY.SalaryMaster WHERE EmpId=@EmpId
	  DELETE FROM PAY.TaxHistory WHERE EmpId=@EmpId

	   DELETE FROM [dbo].[EmpLeave] WHERE EmpId=@EmpId
 DELETE FROM [dbo].[EmpLeaveMaster] WHERE EmpId=@EmpId
 DELETE FROM [dbo].[EmpTimesheetEntry] WHERE EmpId=@EmpId
  DELETE FROM [dbo].[EmpTimesheetMaster] WHERE EmpId=@EmpId
	    DELETE FROM [PAY].[SalaryMasterMonthly] WHERE EmpId=@EmpId
		 DELETE FROM PAY.PaySlipEmpComponents WHERE EmpId=@EmpId


	  DELETE FROM Employee WHERE EmpId=@EmpId
	END  TRY
	BEGIN CATCH
	DECLARE @ERRORMESSAGE AS NVARCHAR(4000),
			@ERRORSEVERITY AS INT,
			@ERRORSTATE AS INT,
			@ERRORNUMBER AS INT;
		SELECT @ERRORMESSAGE=ERROR_MESSAGE(),
			@ERRORSEVERITY=ERROR_SEVERITY(),
			@ERRORSTATE=ERROR_STATE(),
			@ERRORNUMBER=ERROR_NUMBER();
		RAISERROR( @ERRORMESSAGE,@ERRORSEVERITY,@ERRORSTATE);
	END CATCH
END



GO
/****** Object:  StoredProcedure [dbo].[uspEmpCountByDept]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE PROCEDURE [dbo].[uspEmpCountByDept]

AS
BEGIN
	BEGIN TRY
	Select d.CompanyId,Department,Count(e.EmpId) as EmpCount,l.IsActive  from Departments as d right Join EmpProfessionalDetails as e on d.DepartmentId=e.DepartmentId right Join LOGIN.LoginDetails as l on e.EmpId=l.EmpId where l.IsActive='True'  group by d.CompanyId, Department,l.IsActive
	END  TRY
	BEGIN CATCH
	DECLARE @ERRORMESSAGE AS NVARCHAR(4000),
			@ERRORSEVERITY AS INT,
			@ERRORSTATE AS INT,
			@ERRORNUMBER AS INT;
		SELECT @ERRORMESSAGE=ERROR_MESSAGE(),
			@ERRORSEVERITY=ERROR_SEVERITY(),
			@ERRORSTATE=ERROR_STATE(),
			@ERRORNUMBER=ERROR_NUMBER();
		RAISERROR( @ERRORMESSAGE,@ERRORSEVERITY,@ERRORSTATE);
	END CATCH
END



GO
/****** Object:  StoredProcedure [dbo].[uspEmpCountByGrade]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO


CREATE PROCEDURE [dbo].[uspEmpCountByGrade]

AS
BEGIN
	BEGIN TRY
	Select d.CompanyId,Grade,Count(EmpId) as EmpCount from EmpGrades as d Left Join EmpProfessionalDetails as e on d.GradeId=e.GradeId where EmpId in (Select EmpId from LOGIN.LoginDetails where IsActive='true') group by d.CompanyId,Grade
	END  TRY
	BEGIN CATCH
	DECLARE @ERRORMESSAGE AS NVARCHAR(4000),
			@ERRORSEVERITY AS INT,
			@ERRORSTATE AS INT,
			@ERRORNUMBER AS INT;
		SELECT @ERRORMESSAGE=ERROR_MESSAGE(),
			@ERRORSEVERITY=ERROR_SEVERITY(),
			@ERRORSTATE=ERROR_STATE(),
			@ERRORNUMBER=ERROR_NUMBER();
		RAISERROR( @ERRORMESSAGE,@ERRORSEVERITY,@ERRORSTATE);
	END CATCH
END




GO
/****** Object:  StoredProcedure [dbo].[uspSaveUser]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO


CREATE PROCEDURE [dbo].[uspSaveUser]
@EmpId INT,
@Name NVARCHAR(4000),
@FatherName NVARCHAR(4000)
AS
BEGIN
	BEGIN TRY
	Update Employee Set Name=@Name Where EmpId=@EmpId
	END  TRY
	BEGIN CATCH
	DECLARE @ERRORMESSAGE AS NVARCHAR(4000),
			@ERRORSEVERITY AS INT,
			@ERRORSTATE AS INT,
			@ERRORNUMBER AS INT;
		SELECT @ERRORMESSAGE=ERROR_MESSAGE(),
			@ERRORSEVERITY=ERROR_SEVERITY(),
			@ERRORSTATE=ERROR_STATE(),
			@ERRORNUMBER=ERROR_NUMBER();
		RAISERROR( @ERRORMESSAGE,@ERRORSEVERITY,@ERRORSTATE);
	END CATCH
END



GO
/****** Object:  StoredProcedure [PAY].[usp_MonthlySalStructure]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE
 PROCEDURE [PAY].[usp_MonthlySalStructure]
	@CompanyId int	
	
AS
BEGIN
	Select p.Name,p.Basic,p.HRA,p.EmployeePF as PF,p.Conveyance,p.Medical,p.SpecialAllowance,(ISNULL(p.Basic,0)+ISNULL(p.HRA,0)+ISNULL(p.Conveyance,0)+ISNULL(p.Medical,0)+ISNULL(p.SpecialAllowance,0)) as Gross,(ISNULL(p.Basic,0)+ISNULL(p.HRA,0)+ISNULL(p.EmployeePF,0)+ISNULL(p.Conveyance,0)+ISNULL(p.Medical,0)+ISNULL(p.SpecialAllowance,0)) as MonthlyCTC,p.MonthYear as UpdatedOn from (select e.Name+'['+ep.EmployeeCode+']' as Name,sc.Description,sm.Amount,sm.MonthYear from Pay.SalaryMasterMonthly sm inner join PAY.SalaryComponents sc on sc.SalaryComponentId=sm.SalaryComponentId
inner join Employee e on sm.EmpId=e.EmpId Inner Join EmpProfessionalDetails ep on e.EmpId=ep.EmpId Inner Join LOGIN.LoginDetails l on ep.EmpId=l.EmpId where l.IsActive='true' and sm.Flag='true' and sm.Amount IS Not NULL and e.CompanyId=@CompanyId) as s
PIVOT
(
    SUM(Amount)
    FOR Description IN (Basic, HRA, EmployeePF, Conveyance,Medical,SpecialAllowance)
)AS p
END



GO
/****** Object:  StoredProcedure [PAY].[usp_YTDSum]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE
 PROCEDURE [PAY].[usp_YTDSum]
	@EmpId int	
	
AS
BEGIN
	BEGIN TRY
	
Select * from(
SELECT * FROM (
select PC.EmpId, PC.SalaryComponentId, SC.Description, PC.Amount,CG.GroupName,pc.MonthYear as my,
 Convert(varchar(20),left(DATENAME(MONTH,PC.CreatedDateTime),3))+'_'+CONVERT(varchar,DATENAME(YEAR,PC.CreatedDateTime)) as MonthYear 
from PAY.PaySlipComponents PC
INNER JOIN PAY.SalaryComponents SC ON PC.SalaryComponentId = SC.SalaryComponentId
INNER JOIN PAY.ComponentGroups CG ON SC.GroupId = CG.GroupId
WHERE PC.EmpId = @EmpId AND SC.Description <> 'MonthlyCTC'
) as s 


UNION

SELECT * FROM(
select OSD.EmpId, OSD.SalaryComponentId, SC.Description, OSD.Amount,CG.GroupName,OSD.MonthYear as my,
Convert(varchar(20),left(DATENAME(MONTH,OSD.CreatedDateTime),3))+'_'+CONVERT(varchar,DATENAME(YEAR,OSD.CreatedDateTime)) as MonthYear 
from pay.OtherSalaryComponents OSD 
INNER JOIN PAY.SalaryComponents SC ON OSD.SalaryComponentId = SC.SalaryComponentId
INNER JOIN PAY.ComponentGroups CG ON SC.GroupId = CG.GroupId
where OSD.EmpId = @EmpId 
) as q


UNION

SELECT * FROM(
select SD.EmpId, SD.SalaryComponentId, SC.Description, SD.Amount, CG.GroupName,SD.MonthYear as my,
Convert(varchar(20),left(DATENAME(MONTH,SD.CreatedDateTime),3))+'_'+CONVERT(varchar,DATENAME(YEAR,SD.CreatedDateTime)) as MonthYear 
from pay.SalaryDeductions SD 
INNER JOIN PAY.SalaryComponents SC ON SD.SalaryComponentId = SC.SalaryComponentId
INNER JOIN PAY.ComponentGroups CG ON SC.GroupId = CG.GroupId
where SD.EmpId = @EmpId
) as q ) as res  Order by convert(datetime,my), SalaryComponentId



return

END  TRY
	BEGIN CATCH
	
	END CATCH
END



GO
/****** Object:  StoredProcedure [PAY].[usp_YTDSummary]    Script Date: 8/17/2026 7:56:00 AM ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO



CREATE
 PROCEDURE [PAY].[usp_YTDSummary]
	@EmpId INT
AS
BEGIN
	BEGIN TRY

select * from (
select tab.*, (ISNULL(tab.Apr_2014,0) + ISNULL(tab.May_2014,0)+ISNULL(tab.Jun_2014,0)+ ISNULL(tab.Jul_2014,0)+ ISNULL(tab.Aug_2014,0)+
ISNULL(tab.Sep_2014,0)+ ISNULL(tab.Oct_2014,0)+ ISNULL(tab.Nov_2014,0)+ ISNULL(tab.Dec_2014,0)+ ISNULL(tab.Jan_2015,0)+
ISNULL(tab.Feb_2015,0)+ISNULL(tab.Mar_2015,0)) as Total
 from (

SELECT * FROM (
select PC.EmpId, PC.SalaryComponentId, SC.Description, PC.Amount,CG.GroupName,
 Convert(varchar(20),left(DATENAME(MONTH,PC.CreatedDateTime),3))+'_'+CONVERT(varchar,DATENAME(YEAR,PC.CreatedDateTime)) as MonthYear 
from PAY.PaySlipComponents PC
INNER JOIN PAY.SalaryComponents SC ON PC.SalaryComponentId = SC.SalaryComponentId
INNER JOIN PAY.ComponentGroups CG ON SC.GroupId = CG.GroupId
WHERE PC.EmpId = @EmpId AND SC.Description <> 'MonthlyCTC'
) as s
PIVOT
(
	SUM(Amount)
	FOR MonthYear IN (Apr_2014,May_2014,Jun_2014,Jul_2014,Aug_2014,Sep_2014,Oct_2014,Nov_2014,Dec_2014,Jan_2015,Feb_2015,Mar_2015)
) as p


UNION

SELECT * FROM(
select OSD.EmpId, OSD.SalaryComponentId, SC.Description, OSD.Amount,CG.GroupName,
Convert(varchar(20),left(DATENAME(MONTH,OSD.CreatedDateTime),3))+'_'+CONVERT(varchar,DATENAME(YEAR,OSD.CreatedDateTime)) as MonthYear 
from pay.OtherSalaryComponents OSD 
INNER JOIN PAY.SalaryComponents SC ON OSD.SalaryComponentId = SC.SalaryComponentId
INNER JOIN PAY.ComponentGroups CG ON SC.GroupId = CG.GroupId
where OSD.EmpId = @EmpId
) as q
PIVOT
(
	SUM(Amount)
	FOR MonthYear IN (Apr_2014,May_2014,Jun_2014,Jul_2014,Aug_2014,Sep_2014,Oct_2014,Nov_2014,Dec_2014,Jan_2015,Feb_2015,Mar_2015)
)o

UNION

SELECT * FROM(
select SD.EmpId, SD.SalaryComponentId, SC.Description, SD.Amount, CG.GroupName,
Convert(varchar(20),left(DATENAME(MONTH,SD.CreatedDateTime),3))+'_'+CONVERT(varchar,DATENAME(YEAR,SD.CreatedDateTime)) as MonthYear 
from pay.SalaryDeductions SD 
INNER JOIN PAY.SalaryComponents SC ON SD.SalaryComponentId = SC.SalaryComponentId
INNER JOIN PAY.ComponentGroups CG ON SC.GroupId = CG.GroupId
where SD.EmpId = @EmpId
) as q
PIVOT
(
	SUM(Amount)
	FOR MonthYear IN (Apr_2014,May_2014,Jun_2014,Jul_2014,Aug_2014,Sep_2014,Oct_2014,Nov_2014,Dec_2014,Jan_2015,Feb_2015,Mar_2015)
)y


)tab
)x

END  TRY
	BEGIN CATCH
	DECLARE @ERRORMESSAGE AS NVARCHAR(4000),
			@ERRORSEVERITY AS INT,
			@ERRORSTATE AS INT,
			@ERRORNUMBER AS INT;
		SELECT @ERRORMESSAGE=ERROR_MESSAGE(),
			@ERRORSEVERITY=ERROR_SEVERITY(),
			@ERRORSTATE=ERROR_STATE(),
			@ERRORNUMBER=ERROR_NUMBER();
		RAISERROR( @ERRORMESSAGE,@ERRORSEVERITY,@ERRORSTATE);
	END CATCH
END



GO
